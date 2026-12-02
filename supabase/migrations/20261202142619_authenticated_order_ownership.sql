alter table public.ruono_orders add column customer_user_id uuid references auth.users(id) on delete set null;
create index ruono_orders_customer_date on public.ruono_orders(customer_user_id,created_at desc) where customer_user_id is not null;
create function public.ruono_place_customer_order(expected_revision integer,next_data jsonb,order_id text,idempotency_id uuid,payload_hash text,order_data jsonb,customer_id uuid) returns boolean language plpgsql security invoker set search_path='' as $$
begin
if not public.ruono_place_order(expected_revision,next_data,order_id,idempotency_id,payload_hash,order_data) then return false; end if;
update public.ruono_orders set customer_user_id=customer_id where id=order_id;
return true;
end; $$;
revoke all on function public.ruono_place_customer_order(integer,jsonb,text,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.ruono_place_customer_order(integer,jsonb,text,uuid,text,jsonb,uuid) to service_role;
