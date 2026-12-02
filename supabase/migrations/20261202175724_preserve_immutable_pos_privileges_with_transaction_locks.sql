CREATE OR REPLACE FUNCTION public.ruono_allocate_expense(p_actor uuid, p_id uuid, p_expense uuid, p_channel text, p_transaction text, p_amount bigint, p_note text, p_reverse uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare e public.ruono_expenses%rowtype; a public.ruono_expense_allocations%rowtype; original public.ruono_expense_allocations%rowtype; used numeric;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_id is null or p_expense is null or p_channel is null or p_channel not in ('pos','online') or p_transaction is null or p_amount is null or p_amount<=0 or p_note is null or char_length(trim(p_note)) not between 3 and 500 then raise exception 'Invalid allocation';end if;
select * into strict e from public.ruono_expenses where id=p_expense for update;
if e.status<>'approved' then raise exception 'Approved expense required';end if;
select * into a from public.ruono_expense_allocations where id=p_id;
if found then
if (a.expense_id,a.actor_id,a.channel,a.transaction_id,a.amount_kobo,a.note,a.reverses) is distinct from (p_expense,p_actor,p_channel,p_transaction,p_amount,trim(p_note),p_reverse) then raise exception 'Request conflict';end if;
return to_jsonb(a);
end if;
if p_channel='pos' then perform pg_advisory_xact_lock(hashtextextended(p_transaction,43)); perform 1 from public.ruono_pos_sales where id::text=p_transaction;
else perform 1 from public.ruono_orders where id=p_transaction for update;end if;
if not found then raise exception 'Transaction not found';end if;
if p_reverse is not null then
select * into strict original from public.ruono_expense_allocations where id=p_reverse;
if original.reverses is not null or (original.expense_id,original.channel,original.transaction_id,original.amount_kobo) is distinct from (p_expense,p_channel,p_transaction,p_amount) then raise exception 'Invalid reversal';end if;
else
select coalesce(sum(case when reverses is null then amount_kobo else -amount_kobo end),0) into used from public.ruono_expense_allocations where expense_id=p_expense;
if used+p_amount>e.amount_kobo then raise exception 'Allocation exceeds approved expense';end if;
end if;
insert into public.ruono_expense_allocations(id,expense_id,actor_id,channel,transaction_id,amount_kobo,note,reverses) values(p_id,p_expense,p_actor,p_channel,p_transaction,p_amount,trim(p_note),p_reverse) returning * into a;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,case when p_reverse is null then 'expense_allocation' else 'expense_allocation_reversal' end,'expense',p_expense::text,jsonb_build_object('allocation_id',p_id,'channel',p_channel,'transaction',p_transaction,'amount_kobo',p_amount));
return to_jsonb(a);
end $function$
;
CREATE OR REPLACE FUNCTION public.ruono_record_payment_event(p_actor uuid, p_id uuid, p_channel text, p_transaction text, p_kind text, p_amount bigint, p_fee bigint, p_method text, p_reference text, p_note text, p_occurred timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare e public.ruono_payment_events%rowtype; total bigint; state text; received numeric; refunded numeric; sale_time timestamptz;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_id is null or p_channel is null or p_channel not in ('pos','online') or p_kind is null or p_kind not in ('receipt','refund') or p_amount is null or p_amount not between 1 and 100000000000 or p_fee<0 or p_fee>100000000000 or p_method is null or p_method not in ('cash','transfer','card') or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_note is null or char_length(trim(p_note)) not between 3 and 500 or p_occurred is null or p_occurred>now() then raise exception 'Invalid payment event'; end if;
if p_channel='pos' then
 perform pg_advisory_xact_lock(hashtextextended(p_transaction,43));
 select total_kobo,created_at into total,sale_time from public.ruono_pos_sales where id::text=p_transaction;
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
end $function$
;