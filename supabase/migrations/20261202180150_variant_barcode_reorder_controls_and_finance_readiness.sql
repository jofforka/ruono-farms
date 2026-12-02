create table public.ruono_variant_controls(
 sku text primary key, barcode text unique check(barcode is null or barcode ~ '^[0-9A-Z-]{4,32}$'),
 reorder_level integer not null default 5 check(reorder_level between 0 and 1000000000),
 updated_by uuid not null references public.ruono_staff_members(user_id), updated_at timestamptz not null default now()
);
alter table public.ruono_variant_controls enable row level security;
revoke all on public.ruono_variant_controls from public,anon,authenticated,service_role;
grant select,insert,update on public.ruono_variant_controls to service_role;
create function public.ruono_set_variant_controls(p_actor uuid,p_sku text,p_barcode text,p_level integer) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ruono_variant_controls%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_sku is null or length(p_sku)>128 or p_level is null or p_level not between 0 and 1000000000 or (p_barcode is not null and p_barcode !~ '^[0-9A-Z-]{4,32}$') then raise exception 'Invalid variant controls';end if;
if not exists(select 1 from public.ruono_catalogue c cross join lateral jsonb_array_elements(c.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v where c.id=1 and v->>'id'=p_sku) then raise exception 'Variant not found';end if;
insert into public.ruono_variant_controls(sku,barcode,reorder_level,updated_by) values(p_sku,p_barcode,p_level,p_actor) on conflict(sku) do update set barcode=excluded.barcode,reorder_level=excluded.reorder_level,updated_by=p_actor,updated_at=now() returning * into c;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'variant_controls','variant',p_sku,jsonb_build_object('barcode',p_barcode,'reorder_level',p_level));
return to_jsonb(c)-'updated_by';
end $$;
revoke all on function public.ruono_set_variant_controls(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.ruono_set_variant_controls(uuid,text,text,integer) to service_role;
create function public.ruono_financial_release_readiness(p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare sales bigint; orders bigint; events bigint; unmatched bigint; no_cost bigint; unallocated numeric; uncounted bigint; market bigint;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select count(*) into sales from public.ruono_pos_sales;
select count(*) into orders from public.ruono_orders where status<>'cancelled';
select count(*),count(*) filter(where not exists(select 1 from public.ruono_payment_settlement_checks c where c.payment_id=e.id and c.reverses is null and not exists(select 1 from public.ruono_payment_settlement_checks r where r.reverses=c.id))) into events,unmatched from public.ruono_payment_events e;
select count(*) into no_cost from (select 'pos' channel,id::text as transaction_id from public.ruono_pos_sales union all select 'online',id from public.ruono_orders where status='fulfilled') t where not exists(select 1 from public.ruono_sale_cost_snapshots s where s.channel=t.channel and s.transaction_id=t.transaction_id) or exists(select 1 from public.ruono_sale_cost_snapshots s where s.channel=t.channel and s.transaction_id=t.transaction_id and s.unit_cost_kobo is null);
select coalesce(sum(e.amount_kobo-coalesce((select sum(case when a.reverses is null then a.amount_kobo else -a.amount_kobo end) from public.ruono_expense_allocations a where a.expense_id=e.id),0)),0) into unallocated from public.ruono_expenses e where status='approved';
select count(*) into uncounted from public.ruono_catalogue c cross join lateral jsonb_array_elements(c.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v where c.id=1 and v->>'stock' is null;
select count(*) into market from public.ruono_market_requests where status='delivered';
return jsonb_build_object('pos_sales',sales,'noncancelled_orders',orders,'payment_events',events,'unmatched_events',unmatched,'transactions_missing_cost_snapshots',no_cost,'unallocated_approved_expenses_kobo',unallocated::text,'uncounted_variants',uncounted,'delivered_market_requests_outside_sales_ledger',market,'distributable_profit_kobo',null,'release_allowed',false,'blockers',jsonb_build_array('Approved accounting and profit-sharing basis required','Complete sales, refunds, settlement and overhead reconciliation required','Independent production acceptance required'));
end $$;
revoke all on function public.ruono_financial_release_readiness(uuid) from public,anon,authenticated;
grant execute on function public.ruono_financial_release_readiness(uuid) to service_role;