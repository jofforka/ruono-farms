create table public.ruono_stock_returns(
 id uuid primary key, actor_id uuid not null references public.ruono_staff_members(user_id),
 refund_id uuid not null references public.ruono_payment_events(id), channel text not null check(channel in ('pos','online')),
 transaction_id text not null,sku text not null,quantity integer not null check(quantity>0),
 condition text not null check(condition in ('resellable','unsellable')),
 before_qty integer, after_qty integer, original_unit_cost_kobo numeric(30,12),
 evidence text not null check(char_length(trim(evidence)) between 3 and 500),
 created_at timestamptz not null default now(),
 check((condition='resellable' and before_qty is not null and after_qty=before_qty+quantity) or (condition='unsellable' and before_qty is null and after_qty is null))
);
create index ruono_return_sale_sku_idx on public.ruono_stock_returns(channel,transaction_id,sku);
alter table public.ruono_stock_returns enable row level security;
revoke all on public.ruono_stock_returns from public,anon,authenticated,service_role;
grant select,insert on public.ruono_stock_returns to service_role;
create function public.ruono_record_stock_return(p_actor uuid,p_id uuid,p_refund uuid,p_sku text,p_qty integer,p_condition text,p_evidence text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare cat public.ruono_catalogue%rowtype; e public.ruono_payment_events%rowtype; prior public.ruono_stock_returns%rowtype; lines jsonb; sold numeric; already numeric; sale_status text; path text[]; old_qty integer; new_qty integer; original_cost numeric; old_cost numeric; result public.ruono_stock_returns%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_id is null or p_refund is null or p_sku is null or char_length(p_sku) not between 1 and 128 or p_qty is null or p_qty<=0 or p_condition is null or p_condition not in ('resellable','unsellable') or p_evidence is null or char_length(trim(p_evidence)) not between 3 and 500 then raise exception 'Invalid return';end if;
select * into strict cat from public.ruono_catalogue where id=1 for update;
select * into strict e from public.ruono_payment_events where id=p_refund and kind='refund';
select * into prior from public.ruono_stock_returns where id=p_id;
if found then
 if (prior.actor_id,prior.refund_id,prior.sku,prior.quantity,prior.condition,prior.evidence) is distinct from (p_actor,p_refund,p_sku,p_qty,p_condition,trim(p_evidence)) then raise exception 'Return request conflict';end if;
 return to_jsonb(prior);
end if;
if e.channel='pos' then
 perform pg_advisory_xact_lock(hashtextextended(e.transaction_id,43));
 select s.lines into lines from public.ruono_pos_sales s where s.id::text=e.transaction_id;
else
 select o.data->'lines',o.status into lines,sale_status from public.ruono_orders o where o.id=e.transaction_id for update;
 if sale_status is distinct from 'fulfilled' then raise exception 'Only fulfilled online orders can be returned; cancellation already restores reserved stock';end if;
end if;
perform pg_advisory_xact_lock(hashtextextended(p_refund::text,42));
if not exists(select 1 from public.ruono_payment_settlement_checks c where c.payment_id=p_refund and c.reverses is null and not exists(select 1 from public.ruono_payment_settlement_checks r where r.reverses=c.id)) then raise exception 'Independently reconciled refund required';end if;
select sum((l->>'quantity')::numeric*(component->>'quantity')::numeric) into sold from jsonb_array_elements(coalesce(lines,'[]')) l cross join lateral jsonb_array_elements(coalesce(l->'components','[]')) component where component->>'sku'=p_sku;
select coalesce(sum(quantity),0) into already from public.ruono_stock_returns where channel=e.channel and transaction_id=e.transaction_id and sku=p_sku;
if sold is null or sold<=0 or already+p_qty>sold then raise exception 'Return quantity exceeds original sold units';end if;
select unit_cost_kobo into original_cost from public.ruono_sale_cost_snapshots where channel=e.channel and transaction_id=e.transaction_id and sku=p_sku and quantity=sold;
if p_condition='resellable' then
 select array['products',(pi-1)::text,'variants',(vi-1)::text,'stock'],(v->>'stock')::integer into path,old_qty
 from jsonb_array_elements(cat.data->'products') with ordinality p(product,pi)
 cross join lateral jsonb_array_elements(product->'variants') with ordinality z(v,vi) where v->>'id'=p_sku;
 if path is null or old_qty is null or old_qty::bigint+p_qty>1000000000 then raise exception 'Counted inventory required for restocking';end if;
 new_qty:=old_qty+p_qty;
 select unit_cost_kobo into old_cost from public.ruono_inventory_valuation where sku=p_sku and quantity=old_qty;
 update public.ruono_catalogue set data=jsonb_set(cat.data,path,to_jsonb(new_qty),false),revision=revision+1 where id=1;
 update public.ruono_inventory_valuation set unit_cost_kobo=public.ruono_weighted_unit_cost(old_qty,old_cost,p_qty,original_cost),updated_at=now() where sku=p_sku and quantity=new_qty;
end if;
insert into public.ruono_stock_returns(id,actor_id,refund_id,channel,transaction_id,sku,quantity,condition,before_qty,after_qty,original_unit_cost_kobo,evidence)
values(p_id,p_actor,p_refund,e.channel,e.transaction_id,p_sku,p_qty,p_condition,old_qty,new_qty,original_cost,trim(p_evidence)) returning * into result;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'stock_return_recorded','transaction',e.transaction_id,jsonb_build_object('id',p_id,'refund_id',p_refund,'sku',p_sku,'quantity',p_qty,'condition',p_condition));
return to_jsonb(result);
end $$;
create function public.ruono_return_workspace(p_actor uuid,p_channel text,p_transaction text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb; lines jsonb; items jsonb; history jsonb; refunds jsonb;
begin
d:=public.ruono_settlement_report(p_actor,p_channel,p_transaction);
if p_channel='pos' then select s.lines into lines from public.ruono_pos_sales s where s.id::text=p_transaction;
else select o.data->'lines' into lines from public.ruono_orders o where o.id=p_transaction;end if;
select coalesce(jsonb_agg(to_jsonb(x) order by x.sku),'[]') into items from (
select c->>'sku' sku,max(c->>'product') product,max(c->>'variant') variant,sum((l->>'quantity')::numeric*(c->>'quantity')::numeric) sold,
coalesce((select sum(r.quantity) from public.ruono_stock_returns r where r.channel=p_channel and r.transaction_id=p_transaction and r.sku=c->>'sku'),0) returned
from jsonb_array_elements(coalesce(lines,'[]')) l cross join lateral jsonb_array_elements(coalesce(l->'components','[]')) c group by c->>'sku') x;
select coalesce(jsonb_agg(to_jsonb(r)-'actor_id' order by r.created_at,r.id),'[]') into history from public.ruono_stock_returns r where r.channel=p_channel and r.transaction_id=p_transaction;
select coalesce(jsonb_agg(to_jsonb(e)-'actor_id' order by e.occurred_at,e.id),'[]') into refunds from public.ruono_payment_events e where e.channel=p_channel and e.transaction_id=p_transaction and e.kind='refund' and exists(select 1 from public.ruono_payment_settlement_checks c where c.payment_id=e.id and c.reverses is null and not exists(select 1 from public.ruono_payment_settlement_checks r where r.reverses=c.id));
return jsonb_build_object('channel',p_channel,'transaction',p_transaction,'status',d->'status','items',items,'returns',history,'matched_refunds',refunds,'eligible',p_channel='pos' or d->>'status'='fulfilled','profit_review_blocked',true);
end $$;
revoke all on function public.ruono_record_stock_return(uuid,uuid,uuid,text,integer,text,text),public.ruono_return_workspace(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ruono_record_stock_return(uuid,uuid,uuid,text,integer,text,text),public.ruono_return_workspace(uuid,text,text) to service_role;