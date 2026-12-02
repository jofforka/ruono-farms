create table public.ruono_pos_sales (
id uuid primary key default gen_random_uuid(),
request_id uuid not null unique,
actor_id uuid not null references public.ruono_staff_members(user_id) on delete restrict,
lines jsonb not null check(jsonb_typeof(lines)='array' and jsonb_array_length(lines) between 1 and 100),
total_kobo bigint not null check(total_kobo>0),
payment_method text not null check(payment_method in ('cash','transfer','card')),
created_at timestamptz not null default now()
);
alter table public.ruono_pos_sales enable row level security;
revoke all on public.ruono_pos_sales from public,anon,authenticated;
grant select,insert on public.ruono_pos_sales to service_role;
create index ruono_pos_sales_created_idx on public.ruono_pos_sales(created_at desc);
