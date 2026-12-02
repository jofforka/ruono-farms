update public.ruono_catalogue c
set data=jsonb_set(c.data,'{categories}',c.data->'categories'||(
select jsonb_agg(jsonb_build_object('id',n.id,'name',n.name,'position',n.position) order by n.position)
from (values ('fresh-fruits','Fresh fruits',13),('fresh-vegetables','Fresh vegetables',14),('fresh-herbs','Fresh herbs & aromatics',15)) n(id,name,position)
where not exists(select 1 from jsonb_array_elements(c.data->'categories') x where x->>'id'=n.id)
)),revision=revision+1
where c.id=1 and exists(select 1 from (values ('fresh-fruits'),('fresh-vegetables'),('fresh-herbs')) n(id) where not exists(select 1 from jsonb_array_elements(c.data->'categories') x where x->>'id'=n.id));