\set ON_ERROR_STOP on
begin;
do $$
declare t text; f text; missing integer;
begin
 foreach t in array array['ruono_catalogue','ruono_orders','ruono_staff_members','ruono_inventory_valuation','ruono_sale_cost_snapshots','ruono_payment_events','ruono_payment_settlement_checks','ruono_investor_agreements','ruono_earnings_entries','ruono_earnings_payouts','ruono_stock_returns'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t and c.relrowsecurity) then raise exception 'Missing RLS-enabled table: %',t; end if;
 end loop;
 foreach f in array array['public.ruono_place_order(integer,jsonb,text,uuid,text,jsonb)','public.ruono_place_customer_order(integer,jsonb,text,uuid,text,jsonb,uuid)','public.ruono_change_order_status(integer,jsonb,text,text,text)','public.ruono_record_stock_return(uuid,uuid,uuid,text,integer,text,text)'] loop
  if to_regprocedure(f) is null then raise exception 'Missing RPC: %',f;end if;
  if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute') then raise exception 'Unsafe client execution privilege: %',f;end if;
  if not has_function_privilege('service_role',f,'execute') then raise exception 'Missing service permission: %',f;end if;
 end loop;
 if has_table_privilege('anon','public.ruono_stock_returns','select') or has_table_privilege('authenticated','public.ruono_stock_returns','insert') or has_table_privilege('service_role','public.ruono_stock_returns','update') then raise exception 'Unsafe stock-return access';end if;
 if not exists(select 1 from public.ruono_catalogue where id=1 and jsonb_array_length(data->'products')>0) then raise exception 'Missing catalogue seed';end if;
 select count(*) into missing from public.ruono_catalogue c cross join lateral jsonb_array_elements(c.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v left join public.ruono_inventory_valuation val on val.sku=v->>'id' where val.sku is null;
 if missing<>0 then raise exception 'Missing inventory valuation rows: %',missing;end if;
 if exists(select 1 from public.ruono_catalogue c cross join lateral jsonb_array_elements(c.data->'products') p cross join lateral jsonb_array_elements(p->'variants') v join public.ruono_inventory_valuation val on val.sku=v->>'id' where c.id=1 and val.quantity is distinct from (v->>'stock')::integer) then raise exception 'Valuation quantity differs from catalogue';end if;
 if exists(select 1 from public.ruono_inventory_valuation where quantity is null and unit_cost_kobo is not null) then raise exception 'Unknown stock carries a unit cost';end if;
end $$;
select 'Fresh schema, RLS, RPC privileges, catalogue and valuation coverage passed' as result;
rollback;

-- The workflow runs exclusively inside its disposable local Supabase container.
-- Exercise actual service-role order RPCs, not mocked HTTP responses.
begin;
insert into auth.users(id,email,aud,role,email_confirmed_at)
values ('55555555-5555-4555-8555-555555555555','checkout-fixture@example.invalid','authenticated','authenticated',now());
set local role service_role;
do $checkout$
declare
 c public.ruono_catalogue%rowtype;
 chosen_sku text;
 stock_path text[];
 buyer constant uuid:='55555555-5555-4555-8555-555555555555';
 guest constant text:='test-guest-order-0000001';
 member_order constant text:='test-member-order-000001';
 req constant uuid:='66666666-6666-4666-8666-666666666666';
 member_req constant uuid:='77777777-7777-4777-8777-777777777777';
 payload jsonb;
begin
 select * into strict c from public.ruono_catalogue where id=1;
 select v->>'id',array['products',(pi-1)::text,'variants',(vi-1)::text,'stock']
 into strict chosen_sku,stock_path
 from jsonb_array_elements(c.data->'products') with ordinality p(product,pi)
 cross join lateral jsonb_array_elements(product->'variants') with ordinality z(v,vi)
 where v->>'stock' is null limit 1;
 update public.ruono_catalogue set data=jsonb_set(c.data,stock_path,'2'::jsonb),revision=revision+1 where id=1;
 update public.ruono_inventory_valuation set unit_cost_kobo=1234 where sku=chosen_sku and quantity=2;
 select * into strict c from public.ruono_catalogue where id=1;
 payload:=jsonb_build_object('stock',jsonb_build_array(jsonb_build_array(chosen_sku,1)),'lines',jsonb_build_array(jsonb_build_object('kind','product','quantity',1,'components',jsonb_build_array(jsonb_build_object('sku',chosen_sku,'quantity',1)))),'totalKobo',5000,'fulfillment','Pickup');
 if not public.ruono_place_order(c.revision,jsonb_set(c.data,stock_path,'1'::jsonb),guest,req,repeat('a',64),payload) then raise exception 'Guest placement failed';end if;
 select * into strict c from public.ruono_catalogue where id=1;
 if public.ruono_place_order(c.revision,jsonb_set(c.data,stock_path,'0'::jsonb),member_order,req,repeat('a',64),payload) then raise exception 'Duplicate request accepted';end if;
 if not public.ruono_place_customer_order(c.revision,jsonb_set(c.data,stock_path,'0'::jsonb),member_order,member_req,repeat('b',64),payload,buyer) then raise exception 'Member placement failed';end if;
 if not exists(select 1 from public.ruono_orders where id=member_order and customer_user_id=buyer) then raise exception 'Ownership missing';end if;
 if (select count(*) from public.ruono_sale_cost_snapshots where channel='online' and transaction_id in (guest,member_order) and sku=chosen_sku and unit_cost_kobo=1234 and quantity=1)<>2 then raise exception 'Historical cost mismatch';end if;
 select * into strict c from public.ruono_catalogue where id=1;
 if not public.ruono_change_order_status(c.revision,jsonb_set(c.data,stock_path,'1'::jsonb),guest,'pending_confirmation','cancelled') then raise exception 'Guest cancellation failed';end if;
 select * into strict c from public.ruono_catalogue where id=1;
 if not public.ruono_change_order_status(c.revision,jsonb_set(c.data,stock_path,'2'::jsonb),member_order,'pending_confirmation','cancelled') then raise exception 'Member cancellation failed';end if;
 if not exists(select 1 from public.ruono_inventory_valuation where sku=chosen_sku and quantity=2 and unit_cost_kobo=1234) then raise exception 'Restored cost mismatch';end if;
 if (select count(*) from public.ruono_orders where id in (guest,member_order) and status='cancelled')<>2 then raise exception 'Cancelled orders missing';end if;
end $checkout$;
select 'Actual database checkout RPCs, ownership, duplicate rejection, historical costs and cancellation passed' as result;
rollback;
