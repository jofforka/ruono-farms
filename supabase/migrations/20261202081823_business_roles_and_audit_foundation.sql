create table public.ruono_staff_members (
user_id uuid primary key references auth.users(id) on delete restrict,
role text not null check (role in ('super_admin','owner','sales','inventory','finance','dispatch')),
display_name text not null check (char_length(display_name) between 1 and 120),
active boolean not null default true,
created_at timestamptz not null default now()
);
alter table public.ruono_staff_members enable row level security;
revoke all on public.ruono_staff_members from public,anon,authenticated;
grant select on public.ruono_staff_members to authenticated;
create policy staff_read_own on public.ruono_staff_members for select to authenticated using ((select auth.uid())=user_id);
create table public.ruono_business_audit (
id bigint generated always as identity primary key,
actor_id uuid references auth.users(id) on delete restrict,
action text not null,
entity_type text not null,
entity_id text,
details jsonb not null default '{}'::jsonb,
created_at timestamptz not null default now()
);
alter table public.ruono_business_audit enable row level security;
revoke all on public.ruono_business_audit from public,anon,authenticated;
grant select on public.ruono_business_audit to authenticated;
create policy super_admin_read_audit on public.ruono_business_audit for select to authenticated using (exists(select 1 from public.ruono_staff_members s where s.user_id=(select auth.uid()) and s.active and s.role='super_admin'));
