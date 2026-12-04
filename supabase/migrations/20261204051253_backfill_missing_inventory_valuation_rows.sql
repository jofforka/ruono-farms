-- Initialize missing valuation rows only; preserve every existing quantity and cost.
begin;
lock table public.ruono_catalogue in share row exclusive mode;
insert into public.ruono_inventory_valuation(sku,quantity,unit_cost_kobo)
select v->>'id',(v->>'stock')::integer,null
from public.ruono_catalogue c
cross join lateral jsonb_array_elements(c.data->'products') p
cross join lateral jsonb_array_elements(p->'variants') v
where c.id=1
on conflict(sku) do nothing;
commit;
