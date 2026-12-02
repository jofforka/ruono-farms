create table public.ruono_payment_events (
 id uuid primary key,
 actor_id uuid not null references public.ruono_staff_members(user_id),
 channel text not null check(channel in ('pos','online')),
 transaction_id text not null,
 kind text not null check(kind in ('receipt','refund')),
 amount_kobo bigint not null check(amount_kobo between 1 and 100000000000),
 fee_kobo bigint check(fee_kobo between 0 and 100000000000),
 method text not null check(method in ('cash','transfer','card')),
 evidence_reference text not null check(char_length(trim(evidence_reference)) between 3 and 200),
 note text not null check(char_length(trim(note)) between 3 and 500),
 occurred_at timestamptz not null,
 recorded_at timestamptz not null default now()
);
create unique index ruono_payment_evidence_unique on public.ruono_payment_events(method,lower(trim(evidence_reference)));
create index ruono_payment_transaction_idx on public.ruono_payment_events(channel,transaction_id);
create index ruono_payment_occurred_idx on public.ruono_payment_events(occurred_at);
alter table public.ruono_payment_events enable row level security;
revoke all on public.ruono_payment_events from public,anon,authenticated,service_role;
grant select,insert on public.ruono_payment_events to service_role;
create function public.ruono_record_payment_event(p_actor uuid,p_id uuid,p_channel text,p_transaction text,p_kind text,p_amount bigint,p_fee bigint,p_method text,p_reference text,p_note text,p_occurred timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare e public.ruono_payment_events%rowtype; total bigint; state text; received numeric; refunded numeric; sale_time timestamptz;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_id is null or p_channel is null or p_channel not in ('pos','online') or p_kind is null or p_kind not in ('receipt','refund') or p_amount is null or p_amount not between 1 and 100000000000 or p_fee<0 or p_fee>100000000000 or p_method is null or p_method not in ('cash','transfer','card') or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_note is null or char_length(trim(p_note)) not between 3 and 500 or p_occurred is null or p_occurred>now() then raise exception 'Invalid payment event'; end if;
if p_channel='pos' then
 select total_kobo,created_at into total,sale_time from public.ruono_pos_sales where id::text=p_transaction for update;
else
 select (data->>'totalKobo')::bigint,status,created_at into total,state,sale_time from public.ruono_orders where id=p_transaction for update;
end if;
if total is null or total<=0 then raise exception 'Transaction not found'; end if;
select * into e from public.ruono_payment_events where id=p_id;
if found then
 if (e.actor_id,e.channel,e.transaction_id,e.kind,e.amount_kobo,e.fee_kobo,e.method,e.evidence_reference,e.note,e.occurred_at) is distinct from (p_actor,p_channel,p_transaction,p_kind,p_amount,p_fee,p_method,trim(p_reference),trim(p_note),p_occurred) then raise exception 'Payment request conflict'; end if;
 return to_jsonb(e);
end if;
if p_occurred<sale_time then raise exception 'Payment predates transaction'; end if;
select coalesce(sum(amount_kobo) filter(where kind='receipt'),0),coalesce(sum(amount_kobo) filter(where kind='refund'),0) into received,refunded from public.ruono_payment_events where channel=p_channel and transaction_id=p_transaction;
if p_kind='receipt' and (state='cancelled' or received+p_amount>total) then raise exception 'Receipt exceeds order value or order cancelled'; end if;
if p_kind='refund' and refunded+p_amount>received then raise exception 'Refund exceeds recorded receipts'; end if;
insert into public.ruono_payment_events(id,actor_id,channel,transaction_id,kind,amount_kobo,fee_kobo,method,evidence_reference,note,occurred_at) values(p_id,p_actor,p_channel,p_transaction,p_kind,p_amount,p_fee,p_method,trim(p_reference),trim(p_note),p_occurred) returning * into e;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'payment_'||p_kind,'payment_event',p_id::text,jsonb_build_object('channel',p_channel,'transaction',p_transaction,'amount_kobo',p_amount));
return to_jsonb(e);
end $$;
revoke all on function public.ruono_record_payment_event(uuid,uuid,text,text,text,bigint,bigint,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.ruono_record_payment_event(uuid,uuid,text,text,text,bigint,bigint,text,text,text,timestamptz) to service_role;
create function public.ruono_payment_reconciliation(p_actor uuid,p_channel text,p_transaction text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare total bigint; state text; received numeric; refunded numeric; fees numeric; missing bigint; events jsonb; cost numeric; cost_count bigint; cost_missing bigint;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_channel='pos' then select total_kobo,'recorded' into total,state from public.ruono_pos_sales where id::text=p_transaction;
elsif p_channel='online' then select (data->>'totalKobo')::bigint,status into total,state from public.ruono_orders where id=p_transaction;
else raise exception 'Invalid channel'; end if;
if total is null then raise exception 'Transaction not found'; end if;
select coalesce(sum(amount_kobo) filter(where kind='receipt'),0),coalesce(sum(amount_kobo) filter(where kind='refund'),0),coalesce(sum(fee_kobo),0),count(*) filter(where fee_kobo is null),coalesce(jsonb_agg(to_jsonb(e)-'actor_id' order by occurred_at,id),'[]'::jsonb) into received,refunded,fees,missing,events from public.ruono_payment_events e where channel=p_channel and transaction_id=p_transaction;
select count(*),count(*) filter(where unit_cost_kobo is null),sum(cost_kobo) into cost_count,cost_missing,cost from public.ruono_sale_cost_snapshots where channel=p_channel and transaction_id=p_transaction;
return jsonb_build_object('channel',p_channel,'transaction_id',p_transaction,'status',state,'total_kobo',total,'received_kobo',received,'refunded_kobo',refunded,'known_fees_kobo',fees,'fee_unknown_count',missing,'net_cash_kobo',case when missing=0 then received-refunded-fees else null end,'uncollected_kobo',greatest(total-received,0),'recorded_cost_kobo',case when cost_count>0 and cost_missing=0 then round(cost) else null end,'cost_line_count',cost_count,'cost_unknown_count',cost_missing,'events',events,'profit_kobo',null);
end $$;
revoke all on function public.ruono_payment_reconciliation(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ruono_payment_reconciliation(uuid,text,text) to service_role;
create function public.ruono_cash_period_summary(p_actor uuid,p_start timestamptz,p_end timestamptz) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_start is null or p_end is null or p_end<=p_start or p_end-p_start>interval '366 days' then raise exception 'Invalid reporting period'; end if;
select jsonb_build_object('receipt_kobo',coalesce(sum(amount_kobo) filter(where kind='receipt'),0),'online_receipt_kobo',coalesce(sum(amount_kobo) filter(where channel='online' and kind='receipt'),0),'pos_receipt_kobo',coalesce(sum(amount_kobo) filter(where channel='pos' and kind='receipt'),0),'refund_kobo',coalesce(sum(amount_kobo) filter(where kind='refund'),0),'known_fee_kobo',coalesce(sum(fee_kobo),0),'unknown_fee_count',count(*) filter(where fee_kobo is null),'event_count',count(*),'net_cash_kobo',case when count(*) filter(where fee_kobo is null)=0 then coalesce(sum(case when kind='receipt' then amount_kobo else -amount_kobo end-fee_kobo),0) else null end,'profit_kobo',null) into result from public.ruono_payment_events where occurred_at>=p_start and occurred_at<p_end;
return result;
end $$;
revoke all on function public.ruono_cash_period_summary(uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.ruono_cash_period_summary(uuid,timestamptz,timestamptz) to service_role;
