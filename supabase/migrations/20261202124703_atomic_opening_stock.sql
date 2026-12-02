create or replace function public.ruono_set_opening_stock(p_actor uuid,p_sku text,p_quantity integer,p_revision integer) returns integer language plpgsql security invoker set search_path='' as $$
declare c public.ruono_catalogue%rowtype; pi integer; vi integer; old_stock jsonb;
begin
if p_quantity is null or p_quantity<0 or p_quantity>1000000000 then raise exception 'Invalid quantity'; end if;
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin','operations_staff')) then raise exception 'Access denied'; end if;
select * into strict c from public.ruono_catalogue where id=1 for update;
if c.revision is distinct from p_revision then raise exception 'Catalogue changed; refresh'; end if;
select (p.ord-1)::integer,(v.ord-1)::integer,v.item->'stock' into strict pi,vi,old_stock from jsonb_array_elements(c.data->'products') with ordinality p(item,ord) cross join lateral jsonb_array_elements(p.item->'variants') with ordinality v(item,ord) where v.item->>'id'=p_sku;
if old_stock is not null and old_stock <> 'null'::jsonb then raise exception 'Opening stock already recorded'; end if;
update public.ruono_catalogue set data=jsonb_set(c.data,array['products',pi::text,'variants',vi::text,'stock'],to_jsonb(p_quantity)),revision=c.revision+1 where id=1;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'opening_stock','variant',p_sku,jsonb_build_object('quantity',p_quantity,'previous_revision',c.revision));
return c.revision+1;
end; $$;
revoke all on function public.ruono_set_opening_stock(uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.ruono_set_opening_stock(uuid,text,integer,integer) to service_role;
grant insert on public.ruono_business_audit to service_role;
grant usage on sequence public.ruono_business_audit_id_seq to service_role;
