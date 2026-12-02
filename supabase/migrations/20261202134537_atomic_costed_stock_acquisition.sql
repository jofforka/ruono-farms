create function public.ruono_acquire_stock(p_actor uuid,p_request uuid,p_sku text,p_quantity integer,p_revision integer,p_unit_cost bigint,p_reference text,p_kind text,p_supplier uuid default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.ruono_inventory_acquisitions%rowtype; rev integer;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_quantity is null or p_quantity<1 or p_quantity>1000000000 or p_unit_cost is null or p_unit_cost<0 or p_unit_cost>100000000000 or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_kind is null or p_kind not in ('opening','purchase') then raise exception 'Invalid acquisition'; end if;
perform 1 from public.ruono_catalogue where id=1 for update;
select * into a from public.ruono_inventory_acquisitions where request_id=p_request;
if found then
if (a.actor_id,a.sku,a.quantity,a.unit_cost_kobo,a.reference,a.kind,a.supplier_id) is distinct from (p_actor,p_sku,p_quantity,p_unit_cost,trim(p_reference),p_kind,p_supplier) then raise exception 'Request conflict'; end if;
return jsonb_build_object('id',a.id,'replayed',true);
end if;
if p_supplier is not null and not exists(select 1 from public.ruono_suppliers where id=p_supplier and active) then raise exception 'Invalid supplier'; end if;
if p_kind='opening' then rev:=public.ruono_set_opening_stock(p_actor,p_sku,p_quantity,p_revision); else rev:=public.ruono_restock(p_actor,p_sku,p_quantity,p_revision,trim(p_reference)); end if;
insert into public.ruono_inventory_acquisitions(request_id,actor_id,supplier_id,sku,quantity,unit_cost_kobo,reference,kind) values(p_request,p_actor,p_supplier,p_sku,p_quantity,p_unit_cost,trim(p_reference),p_kind) returning * into a;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'costed_acquisition','acquisition',a.id::text,jsonb_build_object('sku',p_sku,'quantity',p_quantity));
return jsonb_build_object('id',a.id,'revision',rev,'replayed',false);
end; $$;
revoke all on function public.ruono_acquire_stock(uuid,uuid,text,integer,integer,bigint,text,text,uuid) from public,anon,authenticated;
grant execute on function public.ruono_acquire_stock(uuid,uuid,text,integer,integer,bigint,text,text,uuid) to service_role;
