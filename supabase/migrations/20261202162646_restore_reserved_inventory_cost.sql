create or replace function public.ruono_change_order_status(expected_revision integer,next_data jsonb,order_id text,expected_status text,next_status text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ruono_catalogue%rowtype; o public.ruono_orders%rowtype; x record; restored jsonb:='{}'::jsonb;
begin
select * into strict c from public.ruono_catalogue where id=1 for update;
if c.revision is distinct from expected_revision then return false; end if;
select * into o from public.ruono_orders where id=order_id and status=expected_status for update;
if not found then return false; end if;
if next_status='cancelled' then
 if o.status not in ('pending_confirmation','confirmed','packed') then return false; end if;
 if next_data is null then raise exception 'Missing restored catalogue'; end if;
 for x in
 with b as (select v->>'id' sku,(v->>'stock')::integer qty from jsonb_array_elements(c.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v),
 a as (select v->>'id' sku,(v->>'stock')::integer qty from jsonb_array_elements(next_data->'products') p cross join lateral jsonb_array_elements(p->'variants') v),
 expected as (select item->>0 sku,sum((item->>1)::integer) qty from jsonb_array_elements(o.data->'stock') item group by item->>0),
 changes as (select coalesce(b.sku,a.sku) sku,b.qty old_qty,a.qty new_qty from b full join a using(sku) where b.qty is distinct from a.qty or b.sku is null or a.sku is null)
 select coalesce(ch.sku,e.sku) sku,ch.old_qty,ch.new_qty,e.qty expected_qty,val.unit_cost_kobo old_cost,snap.unit_cost_kobo returned_cost
 from changes ch full join expected e using(sku)
 left join public.ruono_inventory_valuation val on val.sku=ch.sku and val.quantity=ch.old_qty
 left join public.ruono_sale_cost_snapshots snap on snap.channel='online' and snap.transaction_id=order_id and snap.sku=e.sku and snap.quantity=e.qty
 loop
  if x.old_qty is null or x.new_qty is null or x.expected_qty is null or x.expected_qty<=0 or x.new_qty::bigint-x.old_qty<>x.expected_qty then raise exception 'Cancellation stock mismatch'; end if;
  restored:=restored||jsonb_build_object(x.sku,public.ruono_weighted_unit_cost(x.old_qty,x.old_cost,x.expected_qty::integer,x.returned_cost));
 end loop;
 update public.ruono_catalogue set revision=revision+1,data=next_data where id=1;
 update public.ruono_inventory_valuation v set unit_cost_kobo=(restored->>v.sku)::numeric,updated_at=now() where restored ? v.sku;
end if;
update public.ruono_orders set status=next_status where id=order_id and status=expected_status;
return true;
end $$;
revoke all on function public.ruono_change_order_status(integer,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function public.ruono_change_order_status(integer,jsonb,text,text,text) to service_role;
