create table public.ruono_sale_cost_snapshots (
 channel text not null check(channel in ('pos','online')),
 transaction_id text not null,
 sku text not null,
 quantity integer not null check(quantity>0),
 unit_cost_kobo numeric(30,12) check(unit_cost_kobo>=0),
 cost_kobo numeric(40,12) generated always as (quantity::numeric*unit_cost_kobo) stored,
 captured_at timestamptz not null default now(),
 primary key(channel,transaction_id,sku)
);
alter table public.ruono_sale_cost_snapshots enable row level security;
revoke all on public.ruono_sale_cost_snapshots from public,anon,authenticated,service_role;
grant select,insert on public.ruono_sale_cost_snapshots to service_role;
create function public.ruono_capture_sale_cost(p_channel text,p_id text,p_before jsonb,p_after jsonb) returns void language sql security invoker set search_path='' as $$
 insert into public.ruono_sale_cost_snapshots(channel,transaction_id,sku,quantity,unit_cost_kobo)
 select p_channel,p_id,b.sku,b.qty-a.qty,val.unit_cost_kobo
 from (select v->>'id' sku,(v->>'stock')::integer qty from jsonb_array_elements(p_before->'products') p cross join lateral jsonb_array_elements(p->'variants') v) b
 join (select v->>'id' sku,(v->>'stock')::integer qty from jsonb_array_elements(p_after->'products') p cross join lateral jsonb_array_elements(p->'variants') v) a using(sku)
 left join public.ruono_inventory_valuation val on val.sku=b.sku and val.quantity=b.qty
 where b.qty>a.qty
$$;
revoke all on function public.ruono_capture_sale_cost(text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.ruono_capture_sale_cost(text,text,jsonb,jsonb) to service_role;
create or replace function public.ruono_commit_pos(p_actor uuid,p_request uuid,p_revision integer,p_next jsonb,p_lines jsonb,p_total bigint,p_payment text,p_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ruono_catalogue%rowtype; sale public.ruono_pos_sales%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin','operations_staff')) then raise exception 'Access denied'; end if;
select * into strict c from public.ruono_catalogue where id=1 for update;
select * into sale from public.ruono_pos_sales where request_id=p_request;
if found then
 if sale.actor_id<>p_actor or sale.request_hash is distinct from p_hash then raise exception 'Request conflict'; end if;
 return to_jsonb(sale)-'request_hash';
end if;
if c.revision is distinct from p_revision then return null; end if;
insert into public.ruono_pos_sales(actor_id,request_id,lines,total_kobo,payment_method,request_hash) values(p_actor,p_request,p_lines,p_total,p_payment,p_hash) returning * into sale;
perform public.ruono_capture_sale_cost('pos',sale.id::text,c.data,p_next);
update public.ruono_catalogue set data=p_next,revision=c.revision+1 where id=1;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'pos_sale','sale',sale.id::text,jsonb_build_object('total_kobo',p_total,'payment_method',p_payment));
return to_jsonb(sale)-'request_hash';
end $$;
create or replace function public.ruono_place_order(expected_revision integer,next_data jsonb,order_id text,idempotency_id uuid,payload_hash text,order_data jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ruono_catalogue%rowtype;
begin
select * into strict c from public.ruono_catalogue where id=1 for update;
if c.revision is distinct from expected_revision then return false; end if;
insert into public.ruono_orders(id,request_id,request_hash,data) values(order_id,idempotency_id,payload_hash,order_data) on conflict(request_id) do nothing;
if not found then return false; end if;
perform public.ruono_capture_sale_cost('online',order_id,c.data,next_data);
update public.ruono_catalogue set revision=revision+1,data=next_data where id=1;
return true;
end $$;
revoke all on function public.ruono_commit_pos(uuid,uuid,integer,jsonb,jsonb,bigint,text,text) from public,anon,authenticated;
grant execute on function public.ruono_commit_pos(uuid,uuid,integer,jsonb,jsonb,bigint,text,text) to service_role;
revoke all on function public.ruono_place_order(integer,jsonb,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ruono_place_order(integer,jsonb,text,uuid,text,jsonb) to service_role;
