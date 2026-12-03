CREATE OR REPLACE FUNCTION public.ruono_return_workspace(p_actor uuid, p_channel text, p_transaction text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare d jsonb; lines jsonb; items jsonb; history jsonb; refunds jsonb;
begin
d:=public.ruono_settlement_report(p_actor,p_channel,p_transaction);
if p_channel='pos' then select s.lines into lines from public.ruono_pos_sales s where s.id::text=p_transaction;
else select o.data->'lines' into lines from public.ruono_orders o where o.id=p_transaction;end if;
with sold_items as (select c->>'sku' sku,max(c->>'product') product,max(c->>'variant') variant,sum((l->>'quantity')::numeric*(c->>'quantity')::numeric) sold from jsonb_array_elements(coalesce(lines,'[]')) l cross join lateral jsonb_array_elements(coalesce(l->'components','[]')) c group by c->>'sku'), returned_items as (select sku,sum(quantity) returned from public.ruono_stock_returns where channel=p_channel and transaction_id=p_transaction group by sku)
select coalesce(jsonb_agg(to_jsonb(x) order by x.sku),'[]') into items from (select s.*,coalesce(r.returned,0) returned from sold_items s left join returned_items r using(sku)) x;
select coalesce(jsonb_agg(to_jsonb(r)-'actor_id' order by r.created_at,r.id),'[]') into history from public.ruono_stock_returns r where r.channel=p_channel and r.transaction_id=p_transaction;
select coalesce(jsonb_agg(to_jsonb(e)-'actor_id' order by e.occurred_at,e.id),'[]') into refunds from public.ruono_payment_events e where e.channel=p_channel and e.transaction_id=p_transaction and e.kind='refund' and exists(select 1 from public.ruono_payment_settlement_checks c where c.payment_id=e.id and c.reverses is null and not exists(select 1 from public.ruono_payment_settlement_checks r where r.reverses=c.id));
return jsonb_build_object('channel',p_channel,'transaction',p_transaction,'status',d->'status','items',items,'returns',history,'matched_refunds',refunds,'eligible',p_channel='pos' or d->>'status'='fulfilled','profit_review_blocked',true);
end $function$
