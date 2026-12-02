create table public.ruono_suppliers(id uuid primary key default gen_random_uuid(),name text not null check(char_length(trim(name)) between 1 and 160),active boolean not null default true,created_at timestamptz not null default now());
create table public.ruono_inventory_acquisitions(id uuid primary key default gen_random_uuid(),request_id uuid not null unique,actor_id uuid not null references public.ruono_staff_members(user_id),supplier_id uuid references public.ruono_suppliers(id),sku text not null check(char_length(sku) between 1 and 128),quantity integer not null check(quantity between 1 and 1000000000),unit_cost_kobo bigint not null check(unit_cost_kobo between 0 and 100000000000),reference text not null check(char_length(trim(reference)) between 3 and 200),kind text not null check(kind in ('opening','purchase')),created_at timestamptz not null default now());
alter table public.ruono_suppliers enable row level security;
alter table public.ruono_inventory_acquisitions enable row level security;
revoke all on public.ruono_suppliers,public.ruono_inventory_acquisitions from public,anon,authenticated;
grant select,insert,update on public.ruono_suppliers to service_role;
grant select,insert on public.ruono_inventory_acquisitions to service_role;
revoke update,delete,truncate on public.ruono_inventory_acquisitions from service_role;
create index ruono_acquisitions_sku_date on public.ruono_inventory_acquisitions(sku,created_at);
