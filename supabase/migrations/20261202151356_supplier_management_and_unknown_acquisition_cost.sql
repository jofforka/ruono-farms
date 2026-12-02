alter table public.ruono_inventory_acquisitions alter column unit_cost_kobo drop not null;

create index ruono_acquisitions_supplier_history
  on public.ruono_inventory_acquisitions (supplier_id, created_at desc, id desc);

create function public.ruono_save_supplier(
  p_actor uuid, p_id uuid, p_name text, p_active boolean, p_create boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  supplier public.ruono_suppliers%rowtype;
  normalized_name text := trim(p_name);
begin
  if not exists (
    select 1 from public.ruono_staff_members
    where user_id = p_actor and active and role in ('owner', 'super_admin')
  ) then raise exception 'Access denied'; end if;

  if p_id is null or normalized_name is null or char_length(normalized_name) not between 1 and 160
    or p_active is null or p_create is null
  then raise exception 'Invalid supplier record'; end if;

  if p_create then
    insert into public.ruono_suppliers(id, name, active) values (p_id, normalized_name, p_active)
    on conflict (id) do nothing returning * into supplier;
    if not found then
      select * into supplier from public.ruono_suppliers where id = p_id;
      if (supplier.name, supplier.active) is distinct from (normalized_name, p_active) then
        return null;
      end if;
      return to_jsonb(supplier);
    end if;
  else
    select * into supplier from public.ruono_suppliers where id = p_id for update;
    if not found then return null; end if;
    if (supplier.name, supplier.active) is not distinct from (normalized_name, p_active) then
      return to_jsonb(supplier);
    end if;
    update public.ruono_suppliers set name = normalized_name, active = p_active
    where id = p_id returning * into supplier;
  end if;

  insert into public.ruono_business_audit(actor_id, action, entity_type, entity_id, details)
  values (p_actor, case when p_create then 'supplier_created' else 'supplier_updated' end,
          'supplier', p_id::text, jsonb_build_object('active', p_active));
  return to_jsonb(supplier);
end;
$$;

revoke all on function public.ruono_save_supplier(uuid, uuid, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.ruono_save_supplier(uuid, uuid, text, boolean, boolean) to service_role;

create or replace function public.ruono_acquire_stock(p_actor uuid,p_request uuid,p_sku text,p_quantity integer,p_revision integer,p_unit_cost bigint,p_reference text,p_kind text,p_supplier uuid default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.ruono_inventory_acquisitions%rowtype; rev integer;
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
if p_kind='opening' then rev:=public.ruono_set_opening_stock(p_actor,p_sku,p_quantity,p_revision); else rev:=public.ruono_restock(p_actor,p_sku,p_quantity,p_revision,trim(p_reference)); end if;
insert into public.ruono_inventory_acquisitions(request_id,actor_id,supplier_id,sku,quantity,unit_cost_kobo,reference,kind) values(p_request,p_actor,p_supplier,p_sku,p_quantity,p_unit_cost,trim(p_reference),p_kind) returning * into a;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'stock_acquisition','acquisition',a.id::text,jsonb_build_object('sku',p_sku,'quantity',p_quantity));
return jsonb_build_object('id',a.id,'revision',rev,'replayed',false);
end; $$;
