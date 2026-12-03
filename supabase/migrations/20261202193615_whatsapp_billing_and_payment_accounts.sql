
create table public.ruono_billing_accounts (
 id bigint generated always as identity primary key,
 bank_name text not null check (char_length(trim(bank_name)) between 2 and 100 and bank_name !~ '[[:cntrl:]]'),
 account_number text not null check (account_number ~ '^[0-9]{10}$'),
 account_name text not null check (char_length(trim(account_name)) between 2 and 150 and account_name !~ '[[:cntrl:]]'),
 created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now()
);
create table public.ruono_bills (
 id uuid primary key,
 customer_name text not null check (char_length(trim(customer_name)) between 1 and 150 and customer_name !~ '[[:cntrl:]]'),
 customer_phone text not null check (customer_phone ~ '^[1-9][0-9]{7,14}$'),
 items jsonb not null,
 delivery_kobo bigint not null check (delivery_kobo between 0 and 100000000000),
 discount_kobo bigint not null check (discount_kobo between 0 and 100000000000),
 total_kobo bigint not null check (total_kobo between 1 and 100000000000),
 account_id bigint not null references public.ruono_billing_accounts(id),
 bank_snapshot jsonb not null,
 created_by uuid not null default auth.uid() references auth.users(id),
 created_at timestamptz not null default now(),
 payment_reference text unique check (payment_reference is null or (char_length(trim(payment_reference)) between 3 and 200 and payment_reference !~ '[[:cntrl:]]')),
 paid_at timestamptz,
 paid_by uuid references auth.users(id),
 check ((payment_reference is null and paid_at is null and paid_by is null) or (payment_reference is not null and paid_at is not null and paid_by is not null))
);
alter table public.ruono_billing_accounts enable row level security;
alter table public.ruono_bills enable row level security;
revoke all on public.ruono_billing_accounts,public.ruono_bills from public,anon,authenticated;
grant select on public.ruono_billing_accounts,public.ruono_bills to authenticated;
grant insert(bank_name,account_number,account_name) on public.ruono_billing_accounts to authenticated;
grant insert(id,customer_name,customer_phone,items,delivery_kobo,discount_kobo,account_id) on public.ruono_bills to authenticated;
grant update(payment_reference) on public.ruono_bills to authenticated;
create policy billing_account_read on public.ruono_billing_accounts for select to authenticated using (exists(select 1 from public.ruono_staff_members s where s.user_id=(select auth.uid()) and s.active and s.role in ('owner','super_admin')));
create policy billing_account_insert on public.ruono_billing_accounts for insert to authenticated with check (created_by=(select auth.uid()) and exists(select 1 from public.ruono_staff_members s where s.user_id=(select auth.uid()) and s.active and s.role='owner'));
create policy bill_read on public.ruono_bills for select to authenticated using (exists(select 1 from public.ruono_staff_members s where s.user_id=(select auth.uid()) and s.active and s.role in ('owner','super_admin')));
create policy bill_insert on public.ruono_bills for insert to authenticated with check (created_by=(select auth.uid()) and exists(select 1 from public.ruono_staff_members s where s.user_id=(select auth.uid()) and s.active and s.role in ('owner','super_admin')));
create policy bill_confirm on public.ruono_bills for update to authenticated using (payment_reference is null and exists(select 1 from public.ruono_staff_members s where s.user_id=(select auth.uid()) and s.active and s.role in ('owner','super_admin'))) with check (paid_by=(select auth.uid()) and exists(select 1 from public.ruono_staff_members s where s.user_id=(select auth.uid()) and s.active and s.role in ('owner','super_admin')));
create function public.ruono_validate_bill() returns trigger language plpgsql security invoker set search_path='' as $$
declare line jsonb; subtotal numeric:=0; q numeric; p numeric; a public.ruono_billing_accounts%rowtype;
begin
 if tg_op='UPDATE' then
  if old.payment_reference is not null or new.payment_reference is null then raise exception 'Only a new full payment confirmation is allowed'; end if;
  new.payment_reference:=trim(new.payment_reference); new.paid_at:=now(); new.paid_by:=auth.uid(); return new;
 end if;
 if jsonb_typeof(new.items) is distinct from 'array' then raise exception 'Items must be an array'; end if;
 if jsonb_array_length(new.items) not between 1 and 50 then raise exception 'Enter 1 to 50 items'; end if;
 for line in select value from jsonb_array_elements(new.items) loop
  if jsonb_typeof(line) is distinct from 'object' or jsonb_typeof(line->'name') is distinct from 'string' or char_length(trim(line->>'name')) not between 1 and 180 or (line->>'name') ~ '[[:cntrl:]]' or jsonb_typeof(line->'quantity') is distinct from 'number' or jsonb_typeof(line->'unitKobo') is distinct from 'number' then raise exception 'Invalid invoice line'; end if;
  q:=(line->>'quantity')::numeric; p:=(line->>'unitKobo')::numeric;
  if q<=0 or q>10000 or q*1000<>trunc(q*1000) or p<0 or p>100000000000 or p<>trunc(p) then raise exception 'Invalid quantity or price'; end if;
  subtotal:=subtotal+round(q*p);
 end loop;
 if new.discount_kobo>subtotal then raise exception 'Discount exceeds subtotal'; end if;
 new.total_kobo:=subtotal-new.discount_kobo+new.delivery_kobo;
 select * into a from public.ruono_billing_accounts order by id desc limit 1;
 if not found or a.id<>new.account_id then raise exception 'Payment account changed or has not been configured. Refresh billing.'; end if;
 new.bank_snapshot:=jsonb_build_object('bank_name',a.bank_name,'account_number',a.account_number,'account_name',a.account_name);
 return new;
end $$;
revoke all on function public.ruono_validate_bill() from public,anon,authenticated;
create trigger ruono_bill_validation before insert or update on public.ruono_bills for each row execute function public.ruono_validate_bill();
create index ruono_bills_created_idx on public.ruono_bills(created_at desc);
create index ruono_bills_account_idx on public.ruono_bills(account_id);
