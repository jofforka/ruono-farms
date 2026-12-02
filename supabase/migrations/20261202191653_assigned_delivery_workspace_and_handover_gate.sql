create table public.ruono_delivery_assignments(
 order_id text primary key references public.ruono_orders(id), staff_id uuid not null references public.ruono_staff_members(user_id),
 assigned_by uuid not null references public.ruono_staff_members(user_id), assigned_at timestamptz not null default now(),
 state text not null default 'assigned' check(state in ('assigned','in_transit','handover_recorded')),
 proof_reference text, proof_note text, proof_at timestamptz, proof_by uuid references public.ruono_staff_members(user_id)
);
alter table public.ruono_delivery_assignments enable row level security;
revoke all on public.ruono_delivery_assignments from public,anon,authenticated,service_role;
grant select,insert,update on public.ruono_delivery_assignments to service_role;
create function public.ruono_assign_delivery(p_actor uuid,p_order text,p_staff uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.ruono_orders%rowtype; a public.ruono_delivery_assignments%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select * into strict o from public.ruono_orders where id=p_order for update;
if o.status not in ('confirmed','packed') or o.data->>'fulfillment' is distinct from 'Delivery' then raise exception 'Order not eligible for delivery assignment';end if;
if not exists(select 1 from public.ruono_staff_members where user_id=p_staff and active and role='operations_staff') then raise exception 'Active operations staff required';end if;
select * into a from public.ruono_delivery_assignments where order_id=p_order for update;
if found and a.staff_id=p_staff then return to_jsonb(a);end if;
if a.state in ('in_transit','handover_recorded') then raise exception 'Delivery already underway; review before reassignment';end if;
insert into public.ruono_delivery_assignments(order_id,staff_id,assigned_by) values(p_order,p_staff,p_actor) on conflict(order_id) do update set staff_id=excluded.staff_id,assigned_by=excluded.assigned_by,assigned_at=now() returning * into a;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'delivery_assigned','order',p_order,jsonb_build_object('staff_id',p_staff));
return to_jsonb(a);
end $$;
create function public.ruono_delivery_progress(p_actor uuid,p_order text,p_state text,p_reference text default null,p_note text default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare o public.ruono_orders%rowtype; a public.ruono_delivery_assignments%rowtype; role_name text;
begin
select role into role_name from public.ruono_staff_members where user_id=p_actor and active;
if role_name is null then raise exception 'Access denied';end if;
select * into strict o from public.ruono_orders where id=p_order for update;
select * into strict a from public.ruono_delivery_assignments where order_id=p_order for update;
if role_name not in ('owner','super_admin') and a.staff_id<>p_actor then raise exception 'Access denied';end if;
if o.status<>'packed' then raise exception 'Packed order required';end if;
if p_state='in_transit' and a.state='in_transit' then return to_jsonb(a);end if;
if p_state='handover_recorded' and a.state='handover_recorded' and a.proof_reference=trim(p_reference) and a.proof_note=trim(p_note) then return to_jsonb(a);end if;
if p_state='in_transit' and a.state='assigned' then update public.ruono_delivery_assignments set state=p_state where order_id=p_order returning * into a;
elsif p_state='handover_recorded' and a.state='in_transit' and p_reference is not null and char_length(trim(p_reference)) between 3 and 200 and p_note is not null and char_length(trim(p_note)) between 3 and 500 then
update public.ruono_delivery_assignments set state=p_state,proof_reference=trim(p_reference),proof_note=trim(p_note),proof_at=now(),proof_by=p_actor where order_id=p_order returning * into a;
else raise exception 'Invalid delivery progress or evidence';end if;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'delivery_'||p_state,'order',p_order,jsonb_build_object('state',p_state));
return to_jsonb(a);
end $$;
create function public.ruono_delivery_workspace(p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare role_name text; d jsonb;
begin
select role into role_name from public.ruono_staff_members where user_id=p_actor and active;
if role_name is null then raise exception 'Access denied';end if;
select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into d from
(select o.id,o.status,o.created_at,o.data->>'fulfillment' fulfillment,(o.data->>'totalKobo')::bigint total_kobo,a.staff_id,a.state delivery_state,a.proof_reference,a.proof_note,a.proof_at,s.display_name staff_name,
case when o.status in ('confirmed','packed') and (role_name in ('owner','super_admin') or a.staff_id=p_actor) then jsonb_build_object('name',o.data->'customer'->>'name','phone',o.data->'customer'->>'phone','address',o.data->'customer'->>'address') else null end customer
from public.ruono_orders o left join public.ruono_delivery_assignments a on a.order_id=o.id left join public.ruono_staff_members s on s.user_id=a.staff_id
where o.data->>'fulfillment'='Delivery' and (role_name in ('owner','super_admin') or (a.staff_id=p_actor and o.status in ('confirmed','packed'))) order by o.created_at desc limit 100) x;
return d;
end $$;
create function public.ruono_require_delivery_handover() returns trigger language plpgsql security invoker set search_path='' as $$
begin
if new.status='fulfilled' and old.status is distinct from new.status and old.data->>'fulfillment'='Delivery' and not exists(select 1 from public.ruono_delivery_assignments where order_id=old.id and state='handover_recorded') then raise exception 'Delivery handover evidence required';end if;
return new;
end $$;
create trigger ruono_require_delivery_handover before update of status on public.ruono_orders for each row execute function public.ruono_require_delivery_handover();
revoke all on function public.ruono_assign_delivery(uuid,text,uuid),public.ruono_delivery_progress(uuid,text,text,text,text),public.ruono_delivery_workspace(uuid),public.ruono_require_delivery_handover() from public,anon,authenticated;
grant execute on function public.ruono_assign_delivery(uuid,text,uuid),public.ruono_delivery_progress(uuid,text,text,text,text),public.ruono_delivery_workspace(uuid),public.ruono_require_delivery_handover() to service_role;