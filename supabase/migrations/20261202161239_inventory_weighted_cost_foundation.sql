create table public.ruono_inventory_valuation (
 sku text primary key,
 quantity integer check(quantity between 0 and 1000000000),
 unit_cost_kobo numeric(30,12) check(unit_cost_kobo>=0),
 updated_at timestamptz not null default now(),
 check(quantity is not null or unit_cost_kobo is null),
 check(quantity is distinct from 0 or unit_cost_kobo is null)
);
alter table public.ruono_inventory_valuation enable row level security;
revoke all on public.ruono_inventory_valuation from public,anon,authenticated;
grant select,insert,update on public.ruono_inventory_valuation to service_role;
create function public.ruono_weighted_unit_cost(old_qty integer,old_cost numeric,added_qty integer,added_cost numeric)
returns numeric language sql immutable security invoker set search_path='' as $$
select case when added_qty is null or added_qty<=0 or added_cost is null or added_cost<0 or old_qty<0 then null
 when old_qty=0 then round(added_cost,12)
 when old_qty is null or old_cost is null or old_cost<0 then null
 else round((old_qty::numeric*old_cost+added_qty::numeric*added_cost)/(old_qty::numeric+added_qty),12) end
$$;
revoke all on function public.ruono_weighted_unit_cost(integer,numeric,integer,numeric) from public,anon,authenticated;
grant execute on function public.ruono_weighted_unit_cost(integer,numeric,integer,numeric) to service_role;
create function public.ruono_sync_inventory_valuation() returns trigger language plpgsql security invoker set search_path='' as $$
declare x record;
begin
for x in
 with before_stock as (select v->>'id' sku,(v->>'stock')::integer qty from jsonb_array_elements(old.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v),
 after_stock as (select v->>'id' sku,(v->>'stock')::integer qty from jsonb_array_elements(new.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v)
 select coalesce(b.sku,a.sku) sku,b.qty before_qty,a.qty after_qty from before_stock b full join after_stock a using(sku)
 where b.qty is distinct from a.qty or b.sku is null or a.sku is null
loop
 insert into public.ruono_inventory_valuation(sku,quantity,unit_cost_kobo) values(x.sku,x.after_qty,null)
 on conflict(sku) do update set quantity=excluded.quantity,unit_cost_kobo=case when x.after_qty>0 and x.after_qty<=x.before_qty and ruono_inventory_valuation.quantity=x.before_qty then ruono_inventory_valuation.unit_cost_kobo else null end,updated_at=now();
end loop;
return new;
end $$;
revoke all on function public.ruono_sync_inventory_valuation() from public,anon,authenticated;
grant execute on function public.ruono_sync_inventory_valuation() to service_role;
create trigger ruono_valuation_stock_sync after update of data on public.ruono_catalogue for each row when(old.data is distinct from new.data) execute function public.ruono_sync_inventory_valuation();
create or replace function public.ruono_acquire_stock(p_actor uuid,p_request uuid,p_sku text,p_quantity integer,p_revision integer,p_unit_cost bigint,p_reference text,p_kind text,p_supplier uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.ruono_inventory_acquisitions%rowtype; rev integer; old_qty integer; old_cost numeric; computed numeric;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_quantity is null or p_quantity<1 or p_quantity>1000000000 or p_unit_cost<0 or p_unit_cost>100000000000 or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_kind is null or p_kind not in ('opening','purchase') then raise exception 'Invalid acquisition'; end if;
perform 1 from public.ruono_catalogue where id=1 for update;
select * into a from public.ruono_inventory_acquisitions where request_id=p_request;
if found then
 if (a.actor_id,a.sku,a.quantity,a.unit_cost_kobo,a.reference,a.kind,a.supplier_id) is distinct from (p_actor,p_sku,p_quantity,p_unit_cost,trim(p_reference),p_kind,p_supplier) then raise exception 'Request conflict'; end if;
 return jsonb_build_object('id',a.id,'replayed',true);
end if;
if p_supplier is not null then
 if p_kind<>'purchase' then raise exception 'Invalid supplier'; end if;
 perform 1 from public.ruono_suppliers where id=p_supplier and active for share;
 if not found then raise exception 'Invalid supplier'; end if;
end if;
select (v->>'stock')::integer into strict old_qty from public.ruono_catalogue c cross join lateral jsonb_array_elements(c.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v where c.id=1 and v->>'id'=p_sku;
select unit_cost_kobo into old_cost from public.ruono_inventory_valuation where sku=p_sku and quantity=old_qty;
if p_kind='opening' then
 rev:=public.ruono_set_opening_stock(p_actor,p_sku,p_quantity,p_revision);
 computed:=public.ruono_weighted_unit_cost(0,null,p_quantity,p_unit_cost);
else
 rev:=public.ruono_restock(p_actor,p_sku,p_quantity,p_revision,trim(p_reference));
 computed:=public.ruono_weighted_unit_cost(old_qty,old_cost,p_quantity,p_unit_cost);
end if;
update public.ruono_inventory_valuation set unit_cost_kobo=computed,updated_at=now() where sku=p_sku and quantity=coalesce(old_qty,0)+p_quantity;
if not found then raise exception 'Valuation balance mismatch'; end if;
insert into public.ruono_inventory_acquisitions(request_id,actor_id,supplier_id,sku,quantity,unit_cost_kobo,reference,kind) values(p_request,p_actor,p_supplier,p_sku,p_quantity,p_unit_cost,trim(p_reference),p_kind) returning * into a;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'stock_acquisition','acquisition',a.id::text,jsonb_build_object('sku',p_sku,'quantity',p_quantity));
return jsonb_build_object('id',a.id,'revision',rev,'replayed',false);
end $$;
revoke all on function public.ruono_acquire_stock(uuid,uuid,text,integer,integer,bigint,text,text,uuid) from public,anon,authenticated;
grant execute on function public.ruono_acquire_stock(uuid,uuid,text,integer,integer,bigint,text,text,uuid) to service_role;
