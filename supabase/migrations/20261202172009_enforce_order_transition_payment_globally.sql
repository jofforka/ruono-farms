create function public.ruono_guard_order_status() returns trigger language plpgsql security invoker set search_path='' as $$
declare total bigint; paid numeric;
begin
if new.status is not distinct from old.status then return new; end if;
if not ((old.status='pending_confirmation' and new.status in ('confirmed','cancelled')) or (old.status='confirmed' and new.status in ('packed','cancelled')) or (old.status='packed' and new.status in ('fulfilled','cancelled'))) then raise exception 'Invalid dispatch transition'; end if;
if new.status='fulfilled' then
total:=(old.data->>'totalKobo')::bigint;
select coalesce(sum(case when kind='receipt' then amount_kobo else -amount_kobo end),0) into paid from public.ruono_payment_events where channel='online' and transaction_id=old.id;
if total is null or total<=0 or paid<total then raise exception 'Full recorded payment required before fulfilment'; end if;
end if;
return new;
end $$;
revoke all on function public.ruono_guard_order_status() from public,anon,authenticated;
grant execute on function public.ruono_guard_order_status() to service_role;
create trigger ruono_guard_order_status before update of status on public.ruono_orders for each row execute function public.ruono_guard_order_status();
