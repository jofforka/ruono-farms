create table public.ruono_payment_settlement_checks(
 id uuid primary key, payment_id uuid not null references public.ruono_payment_events(id), actor_id uuid not null references public.ruono_staff_members(user_id),
 source text not null check(source in ('bank_statement','provider_statement','cash_count')), reference text not null check(char_length(trim(reference)) between 3 and 200),
 settled_amount_kobo bigint not null check(settled_amount_kobo between 0 and 200000000000), confirmed_fee_kobo bigint not null check(confirmed_fee_kobo between 0 and 100000000000),
 settled_at timestamptz not null, note text not null check(char_length(trim(note)) between 3 and 500),
 reverses uuid unique references public.ruono_payment_settlement_checks(id),created_at timestamptz not null default now()
);
create index ruono_settlement_payment_idx on public.ruono_payment_settlement_checks(payment_id);
create unique index ruono_settlement_reference_idx on public.ruono_payment_settlement_checks(source,lower(trim(reference))) where reverses is null;
alter table public.ruono_payment_settlement_checks enable row level security;
revoke all on public.ruono_payment_settlement_checks from public,anon,authenticated,service_role;
grant select,insert on public.ruono_payment_settlement_checks to service_role;
create function public.ruono_confirm_settlement(p_actor uuid,p_id uuid,p_payment uuid,p_source text,p_reference text,p_amount bigint,p_fee bigint,p_settled timestamptz,p_note text,p_reverse uuid default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare e public.ruono_payment_events%rowtype; s public.ruono_payment_settlement_checks%rowtype; original public.ruono_payment_settlement_checks%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_id is null or p_payment is null or p_source is null or p_source not in ('bank_statement','provider_statement','cash_count') or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_amount is null or p_amount<0 or p_amount>200000000000 or p_fee is null or p_fee<0 or p_fee>100000000000 or p_settled is null or p_settled>now() or p_note is null or char_length(trim(p_note)) not between 3 and 500 then raise exception 'Invalid settlement evidence';end if;
perform pg_advisory_xact_lock(hashtextextended(p_payment::text,42));
select * into strict e from public.ruono_payment_events where id=p_payment;
select * into s from public.ruono_payment_settlement_checks where id=p_id;
if found then
if (s.payment_id,s.actor_id,s.source,s.reference,s.settled_amount_kobo,s.confirmed_fee_kobo,s.settled_at,s.note,s.reverses) is distinct from (p_payment,p_actor,p_source,trim(p_reference),p_amount,p_fee,p_settled,trim(p_note),p_reverse) then raise exception 'Request conflict';end if;
return to_jsonb(s);end if;
if p_reverse is null then
if p_actor=e.actor_id then raise exception 'Independent reviewer required';end if;
if (e.method='cash' and p_source<>'cash_count') or (e.method<>'cash' and p_source='cash_count') or p_settled<e.occurred_at or (e.fee_kobo is not null and e.fee_kobo<>p_fee) or p_amount<>(case when e.kind='receipt' then e.amount_kobo-p_fee else e.amount_kobo+p_fee end) then raise exception 'Settlement amount, fee or evidence does not match payment';end if;
if exists(select 1 from public.ruono_payment_settlement_checks c where c.payment_id=p_payment and c.reverses is null and not exists(select 1 from public.ruono_payment_settlement_checks r where r.reverses=c.id)) then raise exception 'Payment already reconciled';end if;
else
select * into strict original from public.ruono_payment_settlement_checks where id=p_reverse;
if original.reverses is not null or (original.payment_id,original.source,original.settled_amount_kobo,original.confirmed_fee_kobo,original.settled_at) is distinct from (p_payment,p_source,p_amount,p_fee,p_settled) then raise exception 'Invalid settlement reversal';end if;
end if;
insert into public.ruono_payment_settlement_checks(id,payment_id,actor_id,source,reference,settled_amount_kobo,confirmed_fee_kobo,settled_at,note,reverses) values(p_id,p_payment,p_actor,p_source,trim(p_reference),p_amount,p_fee,p_settled,trim(p_note),p_reverse) returning * into s;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,case when p_reverse is null then 'settlement_confirmed' else 'settlement_reversed' end,'payment_event',p_payment::text,jsonb_build_object('check_id',p_id,'source',p_source,'settled_amount_kobo',p_amount));
return to_jsonb(s);
end $$;
create function public.ruono_settlement_report(p_actor uuid,p_channel text,p_transaction text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb; n bigint; matched bigint; fee numeric; net numeric; checks jsonb;
begin
d:=public.ruono_payment_reconciliation(p_actor,p_channel,p_transaction);
select count(*),count(c.id),coalesce(sum(c.confirmed_fee_kobo),0),coalesce(sum(case when e.kind='receipt' then c.settled_amount_kobo else -c.settled_amount_kobo end),0) into n,matched,fee,net from public.ruono_payment_events e left join public.ruono_payment_settlement_checks c on c.payment_id=e.id and c.reverses is null and not exists(select 1 from public.ruono_payment_settlement_checks r where r.reverses=c.id) where e.channel=p_channel and e.transaction_id=p_transaction;
select coalesce(jsonb_agg(to_jsonb(c)-'actor_id' order by c.created_at,c.id),'[]'::jsonb) into checks from public.ruono_payment_settlement_checks c join public.ruono_payment_events e on e.id=c.payment_id where e.channel=p_channel and e.transaction_id=p_transaction;
return d||jsonb_build_object('settlement_event_count',n,'settlement_matched_count',matched,'settlement_complete',n>0 and n=matched,'settlement_fee_kobo',case when n>0 and n=matched then fee else null end,'settled_net_kobo',case when n>0 and n=matched then net else null end,'settlement_checks',checks,'distributable_profit_kobo',null);
end $$;
revoke all on function public.ruono_confirm_settlement(uuid,uuid,uuid,text,text,bigint,bigint,timestamptz,text,uuid),public.ruono_settlement_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ruono_confirm_settlement(uuid,uuid,uuid,text,text,bigint,bigint,timestamptz,text,uuid),public.ruono_settlement_report(uuid,text,text) to service_role;