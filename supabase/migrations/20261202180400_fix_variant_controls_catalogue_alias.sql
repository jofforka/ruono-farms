CREATE OR REPLACE FUNCTION public.ruono_set_variant_controls(p_actor uuid, p_sku text, p_barcode text, p_level integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.ruono_variant_controls%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_sku is null or length(p_sku)>128 or p_level is null or p_level not between 0 and 1000000000 or (p_barcode is not null and p_barcode !~ '^[0-9A-Z-]{4,32}$') then raise exception 'Invalid variant controls';end if;
if not exists(select 1 from public.ruono_catalogue cat cross join lateral jsonb_array_elements(cat.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v where cat.id=1 and v->>'id'=p_sku) then raise exception 'Variant not found';end if;
insert into public.ruono_variant_controls(sku,barcode,reorder_level,updated_by) values(p_sku,p_barcode,p_level,p_actor) on conflict(sku) do update set barcode=excluded.barcode,reorder_level=excluded.reorder_level,updated_by=p_actor,updated_at=now() returning * into c;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'variant_controls','variant',p_sku,jsonb_build_object('barcode',p_barcode,'reorder_level',p_level));
return to_jsonb(c)-'updated_by';
end $function$
