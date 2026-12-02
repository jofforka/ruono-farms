create table public.ruono_expense_allocations(
 id uuid primary key, expense_id uuid not null references public.ruono_expenses(id), actor_id uuid not null references public.ruono_staff_members(user_id),
 channel text not null check(channel in ('pos','online')), transaction_id text not null,
 amount_kobo bigint not null check(amount_kobo>0 and amount_kobo<=100000000000), note text not null check(char_length(trim(note)) between 3 and 500),
 reverses uuid unique references public.ruono_expense_allocations(id),created_at timestamptz not null default now()
);
create index ruono_expense_allocation_expense_idx on public.ruono_expense_allocations(expense_id);
create index ruono_expense_allocation_sale_idx on public.ruono_expense_allocations(channel,transaction_id);
alter table public.ruono_expense_allocations enable row level security;
revoke all on public.ruono_expense_allocations from public,anon,authenticated,service_role;
grant select,insert on public.ruono_expense_allocations to service_role;
create function public.ruono_allocate_expense(p_actor uuid,p_id uuid,p_expense uuid,p_channel text,p_transaction text,p_amount bigint,p_note text,p_reverse uuid default null) returns jsonb language plpgsql security invoker set search_path='' as $$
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
if p_channel='pos' then perform 1 from public.ruono_pos_sales where id::text=p_transaction for update;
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
end $$;
create function public.ruono_expense_allocation_register(p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into d from (select e.id,e.category,e.description,e.amount_kobo,e.created_at,(e.amount_kobo-coalesce((select sum(case when a.reverses is null then a.amount_kobo else -a.amount_kobo end) from public.ruono_expense_allocations a where a.expense_id=e.id),0)) as remaining_kobo from public.ruono_expenses e where e.status='approved' order by e.created_at desc limit 100) x;
return d;
end $$;
create function public.ruono_transaction_contribution(p_actor uuid,p_channel text,p_transaction text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb; lines jsonb; cost numeric; allocated numeric; expected_count bigint; missing_count bigint; allocations jsonb; contribution numeric; blockers text[]:=array[]::text[];
begin
d:=public.ruono_payment_reconciliation(p_actor,p_channel,p_transaction);
if p_channel='pos' then select s.lines into lines from public.ruono_pos_sales s where s.id::text=p_transaction;
else select o.data->'lines' into lines from public.ruono_orders o where o.id=p_transaction;end if;
with expected as (select c->>'sku' sku,sum((l->>'quantity')::numeric*(c->>'quantity')::numeric) qty from jsonb_array_elements(coalesce(lines,'[]')) l cross join lateral jsonb_array_elements(coalesce(l->'components','[]')) c group by 1),
actual as (select sku,quantity,unit_cost_kobo,cost_kobo from public.ruono_sale_cost_snapshots where channel=p_channel and transaction_id=p_transaction)
select count(e.sku),count(*) filter(where e.sku is null or a.sku is null or e.qty is distinct from a.quantity::numeric or a.unit_cost_kobo is null),sum(a.cost_kobo) into expected_count,missing_count,cost from expected e full join actual a using(sku);
select coalesce(sum(case when reverses is null then amount_kobo else -amount_kobo end),0),coalesce(jsonb_agg(to_jsonb(a)-'actor_id' order by created_at,id),'[]'::jsonb) into allocated,allocations from public.ruono_expense_allocations a where a.channel=p_channel and a.transaction_id=p_transaction;
if p_channel='online' and d->>'status'<>'fulfilled' then blockers:=array_append(blockers,'Order not fulfilled');end if;
if (d->>'received_kobo')::numeric is distinct from (d->>'total_kobo')::numeric then blockers:=array_append(blockers,'Full receipts not recorded');end if;
if (d->>'refunded_kobo')::numeric<>0 then blockers:=array_append(blockers,'Refund and returned-stock review required');end if;
if (d->>'fee_unknown_count')::int<>0 then blockers:=array_append(blockers,'Payment fees unknown');end if;
if expected_count=0 or missing_count>0 then blockers:=array_append(blockers,'Complete historical inventory cost unavailable');end if;
if exists(select 1 from jsonb_array_elements(coalesce(lines,'[]')) l where l->>'kind' is distinct from 'product') then blockers:=array_append(blockers,'Hamper packaging and component costs require review');end if;
if p_channel='online' and exists(select 1 from public.ruono_orders where id=p_transaction and data->>'fulfillment'='Delivery') then blockers:=array_append(blockers,'Delivery cost completeness requires review');end if;
if cardinality(blockers)=0 then contribution:=(d->>'received_kobo')::numeric-(d->>'known_fees_kobo')::numeric-round(cost)-allocated;end if;
return d||jsonb_build_object('historical_cost_complete',expected_count>0 and missing_count=0,'matched_cost_kobo',case when expected_count>0 and missing_count=0 then round(cost)::text else null end,'allocated_expenses_kobo',allocated::text,'provisional_contribution_kobo',contribution::text,'blockers',to_jsonb(blockers),'allocations',allocations,'distributable_profit_kobo',null);
end $$;
revoke all on function public.ruono_allocate_expense(uuid,uuid,uuid,text,text,bigint,text,uuid),public.ruono_expense_allocation_register(uuid),public.ruono_transaction_contribution(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ruono_allocate_expense(uuid,uuid,uuid,text,text,bigint,text,uuid),public.ruono_expense_allocation_register(uuid),public.ruono_transaction_contribution(uuid,text,text) to service_role;
