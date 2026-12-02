create table public.ruono_stock_losses(
 id uuid primary key, actor_id uuid not null references public.ruono_staff_members(user_id),sku text not null,
 quantity integer not null check(quantity>0),before_qty integer not null,after_qty integer not null check(after_qty>=0),
 reason text not null check(reason in ('spoilage','damage','theft','count_correction','other')),
 evidence text not null check(char_length(evidence) between 3 and 500),
 unit_cost_kobo numeric(30,12),loss_cost_kobo numeric(40,12) generated always as (quantity::numeric*unit_cost_kobo) stored,
 revision integer not null, created_at timestamptz not null default now(),check(before_qty-after_qty=quantity)
);
alter table public.ruono_stock_losses enable row level security;
revoke all on public.ruono_stock_losses from public,anon,authenticated,service_role;
grant select,insert on public.ruono_stock_losses to service_role;
create function public.ruono_record_stock_loss(p_actor uuid,p_id uuid,p_sku text,p_quantity integer,p_revision integer,p_reason text,p_evidence text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ruono_catalogue%rowtype; l public.ruono_stock_losses%rowtype; pi integer; vi integer; qty integer; cost numeric;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_id is null or p_quantity is null or p_quantity not between 1 and 1000000000 or p_reason is null or p_reason not in ('spoilage','damage','theft','count_correction','other') or p_evidence is null or char_length(trim(p_evidence)) not between 3 and 500 then raise exception 'Invalid stock loss'; end if;
select * into strict c from public.ruono_catalogue where id=1 for update;
select * into l from public.ruono_stock_losses where id=p_id;
if found then
if (l.actor_id,l.sku,l.quantity,l.reason,l.evidence) is distinct from (p_actor,p_sku,p_quantity,p_reason,trim(p_evidence)) then raise exception 'Request conflict'; end if;
return to_jsonb(l)||jsonb_build_object('replayed',true);
end if;
if c.revision is distinct from p_revision then raise exception 'Catalogue changed; refresh'; end if;
select (p.ord-1)::int,(v.ord-1)::int,(v.item->>'stock')::int into strict pi,vi,qty from jsonb_array_elements(c.data->'products') with ordinality p(item,ord) cross join lateral jsonb_array_elements(p.item->'variants') with ordinality v(item,ord) where v.item->>'id'=p_sku;
if qty is null or qty<p_quantity then raise exception 'Insufficient counted stock'; end if;
select unit_cost_kobo into cost from public.ruono_inventory_valuation where sku=p_sku and quantity=qty;
insert into public.ruono_stock_losses(id,actor_id,sku,quantity,before_qty,after_qty,reason,evidence,unit_cost_kobo,revision) values(p_id,p_actor,p_sku,p_quantity,qty,qty-p_quantity,p_reason,trim(p_evidence),cost,c.revision+1) returning * into l;
update public.ruono_catalogue set data=jsonb_set(c.data,array['products',pi::text,'variants',vi::text,'stock'],to_jsonb(qty-p_quantity)),revision=c.revision+1 where id=1;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'stock_loss','variant',p_sku,jsonb_build_object('loss_id',p_id,'quantity',p_quantity,'reason',p_reason,'before',qty,'after',qty-p_quantity));
return to_jsonb(l)||jsonb_build_object('replayed',false);
end $$;
revoke all on function public.ruono_record_stock_loss(uuid,uuid,text,integer,integer,text,text) from public,anon,authenticated;
grant execute on function public.ruono_record_stock_loss(uuid,uuid,text,integer,integer,text,text) to service_role;
