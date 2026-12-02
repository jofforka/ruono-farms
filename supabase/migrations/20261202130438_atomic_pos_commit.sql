create function public.ruono_commit_pos(p_actor uuid,p_request uuid,p_revision integer,p_next jsonb,p_lines jsonb,p_total bigint,p_payment text,p_hash text) returns jsonb language plpgsql security invoker set search_path='' as $$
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
update public.ruono_catalogue set data=p_next,revision=c.revision+1 where id=1;
insert into public.ruono_pos_sales(actor_id,request_id,lines,total_kobo,payment_method,request_hash) values(p_actor,p_request,p_lines,p_total,p_payment,p_hash) returning * into sale;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'pos_sale','sale',sale.id::text,jsonb_build_object('total_kobo',p_total,'payment_method',p_payment));
return to_jsonb(sale)-'request_hash';
end; $$;
alter table public.ruono_pos_sales add column request_hash text;
revoke all on function public.ruono_commit_pos(uuid,uuid,integer,jsonb,jsonb,bigint,text,text) from public,anon,authenticated;
grant execute on function public.ruono_commit_pos(uuid,uuid,integer,jsonb,jsonb,bigint,text,text) to service_role;
revoke update,delete,truncate on public.ruono_pos_sales from service_role;
