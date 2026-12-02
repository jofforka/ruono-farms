create function public.ruono_submit_expense(p_actor uuid,p_request uuid,p_amount bigint,p_category text,p_description text,p_payment text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare e public.ruono_expenses%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin','operations_staff')) then raise exception 'Access denied'; end if;
insert into public.ruono_expenses(actor_id,request_id,amount_kobo,category,description,payment_method) values(p_actor,p_request,p_amount,p_category,p_description,p_payment) on conflict(request_id) do nothing returning * into e;
if found then insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'expense_submit','expense',e.id::text,jsonb_build_object('amount_kobo',p_amount)); else select * into strict e from public.ruono_expenses where request_id=p_request; if (e.actor_id,e.amount_kobo,e.category,e.description,e.payment_method) is distinct from (p_actor,p_amount,p_category,p_description,p_payment) then return null; end if; end if;
return to_jsonb(e);
end; $$;
revoke all on function public.ruono_submit_expense(uuid,uuid,bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.ruono_submit_expense(uuid,uuid,bigint,text,text,text) to service_role;
