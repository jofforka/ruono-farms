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
