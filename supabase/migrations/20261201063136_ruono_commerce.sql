begin;

create table if not exists public.ruono_catalogue (
  id smallint primary key check (id = 1),
  revision integer not null default 0,
  data jsonb not null check (jsonb_typeof(data) = 'object')
);

create table if not exists public.ruono_orders (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{24}$'),
  request_id uuid not null unique,
  request_hash text not null,
  status text not null default 'pending_confirmation'
    check (status in ('pending_confirmation', 'confirmed', 'packed', 'fulfilled', 'cancelled')),
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists ruono_orders_recent on public.ruono_orders (created_at desc);

create table if not exists public.ruono_checkout_attempts (
  client_hash text not null,
  bucket bigint not null,
  attempts integer not null,
  primary key (client_hash, bucket)
);
create index if not exists ruono_attempts_bucket on public.ruono_checkout_attempts (bucket);

alter table public.ruono_catalogue enable row level security;
alter table public.ruono_orders enable row level security;
alter table public.ruono_checkout_attempts enable row level security;
revoke all on public.ruono_catalogue, public.ruono_orders, public.ruono_checkout_attempts
  from public, anon, authenticated, service_role;
grant select, update on public.ruono_catalogue to service_role;
grant select, insert, update on public.ruono_orders to service_role;
grant select, insert, update, delete on public.ruono_checkout_attempts to service_role;

create or replace function public.ruono_attempt(client text) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  current_bucket bigint := floor(extract(epoch from now()) / 900);
  used integer;
begin
  delete from public.ruono_checkout_attempts where bucket < current_bucket - 1;
  insert into public.ruono_checkout_attempts as counters (client_hash, bucket, attempts)
    values (client, current_bucket, 1)
    on conflict (client_hash, bucket) do update set attempts = counters.attempts + 1
    where counters.attempts < 10
    returning attempts into used;
  return used is not null;
end;
$$;

create or replace function public.ruono_save_catalogue(expected_revision integer, next_data jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  current_revision integer;
begin
  select revision into current_revision from public.ruono_catalogue where id = 1 for update;
  if current_revision is distinct from expected_revision then return false; end if;

  if exists (
    select 1 from public.ruono_orders o
    cross join lateral jsonb_array_elements(o.data -> 'stock') as reserved(item)
    where o.status in ('pending_confirmation', 'confirmed', 'packed')
      and not exists (
        select 1 from jsonb_array_elements(next_data -> 'products') as products(item)
        cross join lateral jsonb_array_elements(products.item -> 'variants') as variants(item)
        where variants.item ->> 'id' = reserved.item ->> 0
          and jsonb_typeof(variants.item -> 'stock') = 'number'
      )
  ) then
    raise exception using errcode = 'P0001', message = 'ruono_reserved_variant';
  end if;

  update public.ruono_catalogue set revision = revision + 1, data = next_data where id = 1;
  return true;
end;
$$;

create or replace function public.ruono_place_order(
  expected_revision integer, next_data jsonb, order_id text, idempotency_id uuid, payload_hash text, order_data jsonb
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  current_revision integer;
begin
  select revision into current_revision from public.ruono_catalogue where id = 1 for update;
  if current_revision is distinct from expected_revision then return false; end if;

  insert into public.ruono_orders (id, request_id, request_hash, data)
    values (order_id, idempotency_id, payload_hash, order_data)
    on conflict (request_id) do nothing;
  if not found then return false; end if;
  update public.ruono_catalogue set revision = revision + 1, data = next_data where id = 1;
  return true;
end;
$$;

create or replace function public.ruono_change_order_status(
  expected_revision integer, next_data jsonb, order_id text, expected_status text, next_status text
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  current_revision integer;
begin
  select revision into current_revision from public.ruono_catalogue where id = 1 for update;
  if current_revision is distinct from expected_revision then return false; end if;

  update public.ruono_orders set status = next_status where id = order_id and status = expected_status;
  if not found then return false; end if;

  if next_status = 'cancelled' then
    update public.ruono_catalogue set revision = revision + 1, data = next_data where id = 1;
  end if;
  return true;
end;
$$;

revoke all on function public.ruono_attempt(text),
  public.ruono_save_catalogue(integer, jsonb),
  public.ruono_place_order(integer, jsonb, text, uuid, text, jsonb),
  public.ruono_change_order_status(integer, jsonb, text, text, text)
  from public, anon, authenticated;
grant execute on function public.ruono_attempt(text),
  public.ruono_save_catalogue(integer, jsonb),
  public.ruono_place_order(integer, jsonb, text, uuid, text, jsonb),
  public.ruono_change_order_status(integer, jsonb, text, text, text)
  to service_role;

commit;
