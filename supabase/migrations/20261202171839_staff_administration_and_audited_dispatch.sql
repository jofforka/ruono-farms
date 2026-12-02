grant insert,update on public.ruono_staff_members to service_role;
create function public.ruono_manage_operations_staff(p_actor uuid,p_email text,p_name text,p_active boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare target_id uuid; s public.ruono_staff_members%rowtype;
begin
if p_active is null or p_email is null or char_length(trim(p_email)) not between 3 and 254 or p_name is null or char_length(trim(p_name)) not between 1 and 120 then raise exception 'Invalid staff details'; end if;
target_id:=ruono_private.verified_beneficiary(p_actor,p_email);
if target_id=p_actor then raise exception 'Cannot modify own access'; end if;
perform 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin') for share;
if not found then raise exception 'Access denied'; end if;
insert into public.ruono_staff_members(user_id,role,display_name,active) values(target_id,'operations_staff',trim(p_name),p_active) on conflict(user_id) do nothing returning * into s;
if not found then
select * into strict s from public.ruono_staff_members where user_id=target_id for update;
if s.role<>'operations_staff' then raise exception 'Protected administrator account'; end if;
if s.display_name=trim(p_name) and s.active=p_active then return to_jsonb(s); end if;
update public.ruono_staff_members set display_name=trim(p_name),active=p_active where user_id=target_id returning * into s;
end if;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'staff_access','staff',target_id::text,jsonb_build_object('active',p_active,'role','operations_staff'));
return to_jsonb(s);
end $$;
create function public.ruono_set_operations_active(p_actor uuid,p_target uuid,p_active boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.ruono_staff_members%rowtype;
begin
if p_active is null or p_target=p_actor then raise exception 'Invalid staff access change'; end if;
perform 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin') for share;
if not found then raise exception 'Access denied'; end if;
select * into strict s from public.ruono_staff_members where user_id=p_target for update;
if s.role<>'operations_staff' then raise exception 'Protected administrator account'; end if;
if s.active=p_active then return to_jsonb(s); end if;
update public.ruono_staff_members set active=p_active where user_id=p_target returning * into s;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'staff_access','staff',p_target::text,jsonb_build_object('active',p_active,'role','operations_staff'));
return to_jsonb(s);
end $$;
revoke all on function public.ruono_manage_operations_staff(uuid,text,text,boolean),public.ruono_set_operations_active(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ruono_manage_operations_staff(uuid,text,text,boolean),public.ruono_set_operations_active(uuid,uuid,boolean) to service_role;
create function public.ruono_dispatch_transition(p_actor uuid,p_revision integer,p_next jsonb,p_order text,p_expected text,p_status text,p_note text) returns boolean language plpgsql security invoker set search_path='' as $$
declare ok boolean; c public.ruono_catalogue%rowtype; o public.ruono_orders%rowtype;
begin
perform 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin') for share;
if not found then raise exception 'Access denied'; end if;
if p_note is null or char_length(trim(p_note)) not between 3 and 500 or p_status is null or p_expected is null or not ((p_expected='pending_confirmation' and p_status in ('confirmed','cancelled')) or (p_expected='confirmed' and p_status in ('packed','cancelled')) or (p_expected='packed' and p_status in ('fulfilled','cancelled'))) then raise exception 'Invalid dispatch transition'; end if;
select * into strict c from public.ruono_catalogue where id=1 for update;
if c.revision is distinct from p_revision then return false; end if;
select * into o from public.ruono_orders where id=p_order for update;
if not found or o.status<>p_expected then return false; end if;
if p_status='fulfilled' and (select coalesce(sum(case when kind='receipt' then amount_kobo else -amount_kobo end),0) from public.ruono_payment_events where channel='online' and transaction_id=p_order)<coalesce((o.data->>'totalKobo')::bigint,9223372036854775807) then raise exception 'Full recorded payment required before fulfilment'; end if;
ok:=public.ruono_change_order_status(p_revision,p_next,p_order,p_expected,p_status);
if ok then insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'dispatch_status','order',p_order,jsonb_build_object('before',p_expected,'after',p_status,'note',trim(p_note))); end if;
return ok;
end $$;
revoke all on function public.ruono_dispatch_transition(uuid,integer,jsonb,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ruono_dispatch_transition(uuid,integer,jsonb,text,text,text,text) to service_role;
