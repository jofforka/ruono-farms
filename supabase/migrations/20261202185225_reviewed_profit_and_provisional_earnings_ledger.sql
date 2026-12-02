create table public.ruono_profit_reviews(
 id uuid primary key, channel text not null check(channel in ('pos','online')), transaction_id text not null,
 actor_id uuid not null references public.ruono_staff_members(user_id), snapshot jsonb not null, net_profit_kobo numeric(30,0) not null,
 review_reference text not null check(char_length(trim(review_reference)) between 3 and 200),
 note text not null check(char_length(trim(note)) between 3 and 500), created_at timestamptz not null default now(),
 unique(channel,transaction_id)
);
create table public.ruono_earnings_entries(
 id uuid primary key default gen_random_uuid(), review_id uuid not null references public.ruono_profit_reviews(id),
 agreement_id uuid not null references public.ruono_investor_agreements(id), share_bps integer not null check(share_bps between 1 and 10000),
 amount_kobo numeric(30,0) not null check(amount_kobo>=0), created_at timestamptz not null default now(), unique(review_id,agreement_id)
);
alter table public.ruono_profit_reviews enable row level security;
alter table public.ruono_earnings_entries enable row level security;
revoke all on public.ruono_profit_reviews,public.ruono_earnings_entries from public,anon,authenticated,service_role;
grant select,insert on public.ruono_profit_reviews,public.ruono_earnings_entries to service_role;
grant select on public.ruono_earnings_entries to authenticated;
create policy ruono_own_earnings on public.ruono_earnings_entries for select to authenticated using(exists(select 1 from public.ruono_investor_agreements a where a.id=agreement_id and a.beneficiary_id=(select auth.uid())));
create function public.ruono_profit_review_basis(p_actor uuid,p_channel text,p_transaction text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb; s jsonb; sale_time timestamptz; sale_day date; net numeric; candidates jsonb; blockers jsonb;
begin
d:=public.ruono_transaction_contribution(p_actor,p_channel,p_transaction);s:=public.ruono_settlement_report(p_actor,p_channel,p_transaction);
if p_channel='pos' then select created_at into sale_time from public.ruono_pos_sales where id::text=p_transaction;
else select created_at into sale_time from public.ruono_orders where id=p_transaction;end if;
sale_day:=(sale_time at time zone 'Africa/Lagos')::date;
select coalesce(jsonb_agg(b),'[]'::jsonb) into blockers from jsonb_array_elements(d->'blockers') b where b not in(to_jsonb('Payment fees unknown'::text),to_jsonb('Hamper packaging and component costs require review'::text),to_jsonb('Delivery cost completeness requires review'::text));
if s->>'settlement_complete'<>'true' then blockers:=blockers||jsonb_build_array('Independent settlement incomplete');end if;
if jsonb_array_length(blockers)=0 then net:=(s->>'settled_net_kobo')::numeric-(d->>'matched_cost_kobo')::numeric-(d->>'allocated_expenses_kobo')::numeric;end if;
select coalesce(jsonb_agg(jsonb_build_object('agreement_id',a.id,'reference',a.reference,'type',a.agreement_type,'share_bps',a.share_bps,'amount_kobo',case when net is not null then floor(greatest(net,0)*a.share_bps/10000)::text else null end) order by a.id),'[]'::jsonb) into candidates
from public.ruono_investor_agreements a join public.ruono_agreement_approvals v on v.agreement_id=a.id where a.status='active' and v.approved_at<=sale_time and a.effective_from<=sale_day and (a.effective_until is null or a.effective_until>=sale_day);
return jsonb_build_object('channel',p_channel,'transaction',p_transaction,'sale_date',sale_day,'net_after_recorded_costs_kobo',net::text,'matched_cost_kobo',d->'matched_cost_kobo','allocated_expenses_kobo',d->'allocated_expenses_kobo','settled_net_kobo',s->'settled_net_kobo','candidates',candidates,'blockers',blockers,'payment_events',s->'events','settlement_checks',s->'settlement_checks','allocations',d->'allocations');
end $$;
create function public.ruono_record_profit_review(p_actor uuid,p_id uuid,p_channel text,p_transaction text,p_expected jsonb,p_reference text,p_note text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare b jsonb; old public.ruono_profit_reviews%rowtype; c jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_id is null or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_note is null or char_length(trim(p_note)) not between 3 and 500 then raise exception 'Cost completeness evidence required';end if;
perform pg_advisory_xact_lock(hashtextextended(p_channel||':'||p_transaction,99));
select * into old from public.ruono_profit_reviews where id=p_id;
if found then if (old.actor_id,old.channel,old.transaction_id,old.snapshot,old.review_reference,old.note) is distinct from (p_actor,p_channel,p_transaction,p_expected,trim(p_reference),trim(p_note)) then raise exception 'Request conflict';end if;return jsonb_build_object('id',old.id,'status','review_recorded');end if;
b:=public.ruono_profit_review_basis(p_actor,p_channel,p_transaction);
if b is distinct from p_expected then raise exception 'Financial records changed; refresh review';end if;
if jsonb_array_length(b->'blockers')<>0 or b->>'net_after_recorded_costs_kobo' is null then raise exception 'Financial review blocked';end if;
insert into public.ruono_profit_reviews(id,channel,transaction_id,actor_id,snapshot,net_profit_kobo,review_reference,note) values(p_id,p_channel,p_transaction,p_actor,b,(b->>'net_after_recorded_costs_kobo')::numeric,trim(p_reference),trim(p_note));
for c in select value from jsonb_array_elements(b->'candidates') loop
insert into public.ruono_earnings_entries(review_id,agreement_id,share_bps,amount_kobo) values(p_id,(c->>'agreement_id')::uuid,(c->>'share_bps')::integer,(c->>'amount_kobo')::numeric);end loop;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'profit_review_recorded','transaction',p_transaction,jsonb_build_object('review_id',p_id,'channel',p_channel,'note',trim(p_note)));
return jsonb_build_object('id',p_id,'status','review_recorded');
end $$;
create function public.ruono_earnings_register(p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into d from (select r.id,r.channel,r.transaction_id,r.net_profit_kobo::text,r.review_reference,r.note,r.created_at, (r.snapshot=public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id)) as current_basis,coalesce((select jsonb_agg(jsonb_build_object('agreement_id',e.agreement_id,'reference',a.reference,'amount_kobo',e.amount_kobo::text,'share_bps',e.share_bps)) from public.ruono_earnings_entries e join public.ruono_investor_agreements a on a.id=e.agreement_id where e.review_id=r.id),'[]'::jsonb) earnings from public.ruono_profit_reviews r order by r.created_at desc limit 100) x;
return d;
end $$;
revoke all on function public.ruono_profit_review_basis(uuid,text,text),public.ruono_record_profit_review(uuid,uuid,text,text,jsonb,text,text),public.ruono_earnings_register(uuid) from public,anon,authenticated;
grant execute on function public.ruono_profit_review_basis(uuid,text,text),public.ruono_record_profit_review(uuid,uuid,text,text,jsonb,text,text),public.ruono_earnings_register(uuid) to service_role;
