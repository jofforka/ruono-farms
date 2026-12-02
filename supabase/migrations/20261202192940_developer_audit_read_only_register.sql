grant select on public.ruono_business_audit to service_role;
create function public.ruono_admin_audit_page(p_actor uuid,p_before bigint default null) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role='super_admin') then raise exception 'Access denied';end if;
select coalesce(jsonb_agg(to_jsonb(x) order by x.audit_id desc),'[]'::jsonb) into d from (
select a.id audit_id,a.id::text id,a.created_at,a.action,a.entity_type,a.entity_id,coalesce(s.display_name,'Former or system account') actor_name
from public.ruono_business_audit a left join public.ruono_staff_members s on s.user_id=a.actor_id where p_before is null or a.id<p_before order by a.id desc limit 50
) x;
return d;
end $$;
revoke all on function public.ruono_admin_audit_page(uuid,bigint) from public,anon,authenticated;
grant execute on function public.ruono_admin_audit_page(uuid,bigint) to service_role;