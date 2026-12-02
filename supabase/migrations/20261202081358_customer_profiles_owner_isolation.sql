create table public.ruono_customer_profiles (
user_id uuid primary key references auth.users(id) on delete cascade,
full_name text not null default '' check (char_length(full_name)<=120),
phone text not null default '' check (char_length(phone)<=30),
delivery_address text not null default '' check (char_length(delivery_address)<=500)
);
alter table public.ruono_customer_profiles enable row level security;
revoke all on public.ruono_customer_profiles from public, anon, authenticated;
grant select,insert,update,delete on public.ruono_customer_profiles to authenticated;
create policy customer_read_own on public.ruono_customer_profiles for select to authenticated using ((select auth.uid())=user_id);
create policy customer_insert_own on public.ruono_customer_profiles for insert to authenticated with check ((select auth.uid())=user_id);
create policy customer_update_own on public.ruono_customer_profiles for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy customer_delete_own on public.ruono_customer_profiles for delete to authenticated using ((select auth.uid())=user_id);
