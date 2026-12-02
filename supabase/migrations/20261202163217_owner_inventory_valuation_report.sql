create function public.ruono_inventory_valuation_report(p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
with variants as (
 select p->>'name' product,v->>'name' variant,v->>'id' sku,(v->>'stock')::integer quantity
 from public.ruono_catalogue c cross join lateral jsonb_array_elements(c.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v where c.id=1
), records as (
 select a.*,case when a.quantity is null then 'uncounted' when a.quantity=0 then 'empty' when val.unit_cost_kobo is null then 'unknown' else 'valued' end status,
 case when a.quantity>0 then val.unit_cost_kobo end unit_cost,
 case when a.quantity=0 then 0::numeric when a.quantity>0 then a.quantity::numeric*val.unit_cost_kobo end inventory_value
 from variants a left join public.ruono_inventory_valuation val on val.sku=a.sku and val.quantity=a.quantity
)
select jsonb_build_object('as_of',statement_timestamp(),'total_variants',count(*),'uncounted_variants',count(*) filter(where status='uncounted'),'unknown_cost_variants',count(*) filter(where status='unknown'),'valued_variants',count(*) filter(where status='valued'),'empty_variants',count(*) filter(where status='empty'),'known_value_kobo',round(coalesce(sum(inventory_value),0))::text,'complete_value_kobo',case when count(*) filter(where status in ('unknown','uncounted'))=0 then round(coalesce(sum(inventory_value),0))::text else null end,'rows',coalesce(jsonb_agg(jsonb_build_object('product',product,'variant',variant,'sku',sku,'quantity',quantity,'status',status,'unit_cost_kobo',round(unit_cost,4)::text,'value_kobo',round(inventory_value)::text) order by product,variant,sku),'[]'::jsonb)) into result from records;
return result;
end $$;
revoke all on function public.ruono_inventory_valuation_report(uuid) from public,anon,authenticated;
grant execute on function public.ruono_inventory_valuation_report(uuid) to service_role;
