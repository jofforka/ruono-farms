alter table public.ruono_investor_agreements drop constraint ruono_investor_agreements_status_check;
alter table public.ruono_investor_agreements add constraint ruono_investor_agreements_status_check check(status in ('draft','withdrawn','active'));
create table public.ruono_agreement_approvals(
 agreement_id uuid primary key references public.ruono_investor_agreements(id),approved_by uuid not null references public.ruono_staff_members(user_id),
 approval_reference text not null check(char_length(trim(approval_reference)) between 3 and 200),
 profit_basis text not null default 'net_after_all_costs' check(profit_basis='net_after_all_costs'),
 approved_at timestamptz not null default now()
);
alter table public.ruono_agreement_approvals enable row level security;
revoke all on public.ruono_agreement_approvals from public,anon,authenticated,service_role;
grant select,insert on public.ruono_agreement_approvals to service_role;
create function public.ruono_activate_agreement(p_actor uuid,p_id uuid,p_reference text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.ruono_investor_agreements%rowtype; v public.ruono_agreement_approvals%rowtype; total bigint; today date:=(now() at time zone 'Africa/Lagos')::date;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_reference is null or char_length(trim(p_reference)) not between 3 and 200 then raise exception 'Approval reference required';end if;
perform pg_advisory_xact_lock(764321); 
select * into strict a from public.ruono_investor_agreements where id=p_id for update;
if a.status='active' then select * into strict v from public.ruono_agreement_approvals where agreement_id=p_id;if v.approved_by=p_actor and v.approval_reference=trim(p_reference) then return to_jsonb(a)-'beneficiary_id'-'created_by';end if;raise exception 'Already active';end if;
if a.status<>'draft' or a.effective_from<today then raise exception 'Only prospective draft agreements may be activated';end if;
select coalesce(sum(share_bps),0) into total from public.ruono_investor_agreements where status='active' and effective_from<=coalesce(a.effective_until,'infinity'::date) and coalesce(effective_until,'infinity'::date)>=a.effective_from;
if total+a.share_bps>10000 then raise exception 'Overlapping profit shares exceed 100 percent';end if;
insert into public.ruono_agreement_approvals(agreement_id,approved_by,approval_reference) values(p_id,p_actor,trim(p_reference));
update public.ruono_investor_agreements set status='active' where id=p_id returning * into a;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'agreement_activated','agreement',p_id::text,jsonb_build_object('reference',trim(p_reference),'share_bps',a.share_bps,'profit_basis','net_after_all_costs'));
return to_jsonb(a)-'beneficiary_id'-'created_by';
end $$;
create function public.ruono_earnings_preview(p_actor uuid,p_channel text,p_transaction text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb; s jsonb; sale_day date; net numeric; candidates jsonb; blockers jsonb; eligible boolean;
begin
d:=public.ruono_transaction_contribution(p_actor,p_channel,p_transaction);
s:=public.ruono_settlement_report(p_actor,p_channel,p_transaction);
if p_channel='pos' then select (created_at at time zone 'Africa/Lagos')::date into sale_day from public.ruono_pos_sales where id::text=p_transaction;
else select (created_at at time zone 'Africa/Lagos')::date into sale_day from public.ruono_orders where id=p_transaction;end if;
select coalesce(jsonb_agg(b),'[]'::jsonb) into blockers from jsonb_array_elements(d->'blockers') b where b<>to_jsonb('Payment fees unknown'::text);
if s->>'settlement_complete'<>'true' then blockers:=blockers||jsonb_build_array('Independent settlement incomplete');end if;
eligible:=jsonb_array_length(blockers)=0;
if eligible then net:=(s->>'settled_net_kobo')::numeric-(d->>'matched_cost_kobo')::numeric-(d->>'allocated_expenses_kobo')::numeric;end if;
select coalesce(jsonb_agg(jsonb_build_object('agreement_id',a.id,'reference',a.reference,'type',a.agreement_type,'share_bps',a.share_bps,'preview_kobo',case when eligible then floor(greatest(net,0)*a.share_bps/10000)::text else null end) order by a.id),'[]'::jsonb) into candidates
from public.ruono_investor_agreements a join public.ruono_agreement_approvals v on v.agreement_id=a.id where a.status='active' and a.effective_from<=sale_day and (a.effective_until is null or a.effective_until>=sale_day);
return jsonb_build_object('channel',p_channel,'transaction',p_transaction,'sale_date',sale_day,'settlement_complete',s->'settlement_complete','matched_cost_kobo',d->'matched_cost_kobo','allocated_expenses_kobo',d->'allocated_expenses_kobo','illustrative_profit_before_unallocated_costs_kobo',net::text,'candidates',candidates,'blockers',blockers||jsonb_build_array('Final accounting close and all-cost completeness review required'),'payable',false);
end $$;
revoke all on function public.ruono_activate_agreement(uuid,uuid,text),public.ruono_earnings_preview(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ruono_activate_agreement(uuid,uuid,text),public.ruono_earnings_preview(uuid,text,text) to service_role;