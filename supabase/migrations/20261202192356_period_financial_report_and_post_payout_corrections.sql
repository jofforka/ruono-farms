create table public.ruono_payout_corrections(
 id uuid primary key,payout_id uuid not null references public.ruono_earnings_payouts(id),proposed_by uuid not null references public.ruono_staff_members(user_id),
 amount_kobo numeric(30,0) not null check(amount_kobo>0),reason text not null check(char_length(trim(reason)) between 3 and 500),
 accounting_reference text not null check(char_length(trim(accounting_reference)) between 3 and 200),created_at timestamptz not null default now(),
 status text not null default 'proposed' check(status in ('proposed','approved','recovered','cancelled')),
 approved_by uuid references public.ruono_staff_members(user_id),approved_at timestamptz,recovery_reference text,recovered_at timestamptz,recovered_by uuid references public.ruono_staff_members(user_id)
);
create unique index ruono_one_payout_correction on public.ruono_payout_corrections(payout_id) where status<>'cancelled';
create unique index ruono_unique_recovery_reference on public.ruono_payout_corrections(lower(trim(recovery_reference))) where recovery_reference is not null;
alter table public.ruono_payout_corrections enable row level security;
revoke all on public.ruono_payout_corrections from public,anon,authenticated,service_role;
grant select,insert,update on public.ruono_payout_corrections to service_role;
create function public.ruono_payout_correction_action(p_actor uuid,p_id uuid,p_payout uuid,p_action text,p_amount bigint,p_reference text,p_note text,p_at timestamptz default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare pay public.ruono_earnings_payouts%rowtype; e public.ruono_earnings_entries%rowtype; r public.ruono_profit_reviews%rowtype; c public.ruono_payout_corrections%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_id is null or p_payout is null or p_action is null or p_action not in ('propose','approve','record_recovered','cancel') or p_note is null or char_length(trim(p_note)) not between 3 and 500 then raise exception 'Invalid correction action';end if;
select * into strict pay from public.ruono_earnings_payouts where id=p_payout;
select * into strict e from public.ruono_earnings_entries where id=pay.earning_id;
select * into strict r from public.ruono_profit_reviews where id=e.review_id;
perform pg_advisory_xact_lock(hashtextextended(r.channel||':'||r.transaction_id,99));
select * into strict pay from public.ruono_earnings_payouts where id=p_payout for update;
if pay.status<>'paid' then raise exception 'Recorded paid payout required';end if;
select * into c from public.ruono_payout_corrections where id=p_id for update;
if found and c.payout_id<>p_payout then raise exception 'Request conflict';end if;
if p_action='propose' then
 if c.id is not null then if (c.proposed_by,c.amount_kobo,c.accounting_reference,c.reason) is distinct from (p_actor,p_amount::numeric,trim(p_reference),trim(p_note)) then raise exception 'Request conflict';end if;return to_jsonb(c);end if;
 if p_amount is null or p_amount<=0 or p_amount>pay.amount_kobo or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 then raise exception 'Invalid correction amount or evidence';end if;
 if r.snapshot=public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id) then raise exception 'No changed financial basis detected';end if;
 insert into public.ruono_payout_corrections(id,payout_id,proposed_by,amount_kobo,reason,accounting_reference) values(p_id,p_payout,p_actor,p_amount,trim(p_note),trim(p_reference)) returning * into c;
elsif p_action='approve' and c.status='approved' and c.approved_by=p_actor then return to_jsonb(c);
elsif p_action='record_recovered' and c.status='recovered' and c.recovered_by=p_actor and c.recovery_reference=trim(p_reference) and c.recovered_at=p_at then return to_jsonb(c);
elsif p_action='cancel' and c.status='cancelled' then return to_jsonb(c);
elsif p_action='approve' and c.status='proposed' then
 if p_actor=c.proposed_by then raise exception 'Independent correction reviewer required';end if;
 if r.snapshot=public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id) then raise exception 'Financial basis no longer changed';end if;
 update public.ruono_payout_corrections set status='approved',approved_by=p_actor,approved_at=now() where id=p_id returning * into c;
elsif p_action='record_recovered' and c.status='approved' then
 if p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_at is null or p_at<c.approved_at or p_at>now() or p_amount::numeric is distinct from c.amount_kobo then raise exception 'Exact actual recovery evidence required';end if;
 update public.ruono_payout_corrections set status='recovered',recovery_reference=trim(p_reference),recovered_at=p_at,recovered_by=p_actor where id=p_id returning * into c;
elsif p_action='cancel' and c.status in ('proposed','approved') then update public.ruono_payout_corrections set status='cancelled' where id=p_id returning * into c;
else raise exception 'Invalid correction state';end if;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'payout_correction_'||p_action,'payout',p_payout::text,jsonb_build_object('correction_id',p_id,'amount_kobo',c.amount_kobo,'note',trim(p_note)));
return to_jsonb(c);
end $$;
create function public.ruono_payout_correction_register(p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select coalesce(jsonb_agg(to_jsonb(x) order by x.paid_at desc),'[]'::jsonb) into d from (
 select p.id payout_id,p.amount_kobo::text paid_kobo,p.paid_at,p.paid_reference,a.reference,r.channel,r.transaction_id,r.snapshot is distinct from public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id) as changed_basis,
 coalesce((select jsonb_agg(to_jsonb(c)-'proposed_by'-'approved_by'-'recovered_by' order by c.created_at) from public.ruono_payout_corrections c where c.payout_id=p.id),'[]'::jsonb) corrections
 from public.ruono_earnings_payouts p join public.ruono_earnings_entries e on e.id=p.earning_id join public.ruono_investor_agreements a on a.id=e.agreement_id join public.ruono_profit_reviews r on r.id=e.review_id where p.status='paid' order by p.paid_at desc limit 100
) x;
return d;
end $$;
create function public.ruono_period_accounting_report(p_actor uuid,p_start timestamptz,p_end timestamptz) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare base jsonb; sales_count bigint; reviewed bigint; stale bigint; reviewed_net numeric; reviewed_cost numeric; reviewed_expense numeric; unmatched bigint; settled numeric; unallocated numeric; losses numeric; loss_unknown bigint; paid numeric; recovered numeric; pending numeric;
begin
base:=public.ruono_financial_summary(p_actor,p_start,p_end);
with sales as (select 'pos' channel,id::text transaction_id from public.ruono_pos_sales where created_at>=p_start and created_at<p_end union all select 'online',id from public.ruono_orders where created_at>=p_start and created_at<p_end and status<>'cancelled'),
reviews as (select r.*,(r.snapshot=public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id)) current_basis from public.ruono_profit_reviews r join sales s using(channel,transaction_id) where not exists(select 1 from public.ruono_profit_review_voids v where v.review_id=r.id))
select (select count(*) from sales),count(*) filter(where current_basis),count(*) filter(where not current_basis),sum(net_profit_kobo) filter(where current_basis),sum((snapshot->>'matched_cost_kobo')::numeric) filter(where current_basis),sum((snapshot->>'allocated_expenses_kobo')::numeric) filter(where current_basis) into sales_count,reviewed,stale,reviewed_net,reviewed_cost,reviewed_expense from reviews;
select count(*) filter(where c.id is null),sum(case when e.kind='receipt' then c.settled_amount_kobo else -c.settled_amount_kobo end) into unmatched,settled from public.ruono_payment_events e left join public.ruono_payment_settlement_checks c on c.payment_id=e.id and c.reverses is null and not exists(select 1 from public.ruono_payment_settlement_checks x where x.reverses=c.id) where e.occurred_at>=p_start and e.occurred_at<p_end;
select coalesce(sum(e.amount_kobo-coalesce((select sum(case when a.reverses is null then a.amount_kobo else -a.amount_kobo end) from public.ruono_expense_allocations a where a.expense_id=e.id),0)),0) into unallocated from public.ruono_expenses e where e.status='approved' and e.created_at>=p_start and e.created_at<p_end;
select coalesce(sum(loss_cost_kobo),0),count(*) filter(where loss_cost_kobo is null) into losses,loss_unknown from public.ruono_stock_losses where created_at>=p_start and created_at<p_end;
select coalesce(sum(amount_kobo),0) into paid from public.ruono_earnings_payouts where status='paid' and paid_at>=p_start and paid_at<p_end;
select coalesce(sum(amount_kobo),0) into recovered from public.ruono_payout_corrections where status='recovered' and recovered_at>=p_start and recovered_at<p_end;
select coalesce(sum(amount_kobo),0) into pending from public.ruono_payout_corrections where status in ('proposed','approved') and created_at>=p_start and created_at<p_end;
return base||jsonb_build_object('sales_in_period',sales_count,'current_review_count',reviewed,'stale_review_count',stale,'unreviewed_count',greatest(sales_count-reviewed-stale,0),'reviewed_net_profit_subtotal_kobo',reviewed_net::text,'reviewed_inventory_cost_kobo',reviewed_cost::text,'reviewed_allocated_expense_kobo',reviewed_expense::text,'unmatched_payment_events',unmatched,'matched_payment_net_subtotal_kobo',settled::text,'unallocated_approved_expenses_kobo',unallocated::text,'known_stock_loss_cost_kobo',round(losses)::text,'unknown_stock_loss_count',loss_unknown,'recorded_payouts_kobo',paid::text,'recorded_recoveries_kobo',recovered::text,'pending_corrections_kobo',pending::text,'period_net_profit_kobo',null,'statement_complete',false);
end $$;
revoke all on function public.ruono_payout_correction_action(uuid,uuid,uuid,text,bigint,text,text,timestamptz),public.ruono_payout_correction_register(uuid),public.ruono_period_accounting_report(uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.ruono_payout_correction_action(uuid,uuid,uuid,text,bigint,text,text,timestamptz),public.ruono_payout_correction_register(uuid),public.ruono_period_accounting_report(uuid,timestamptz,timestamptz) to service_role;