create table public.ruono_expenses(id uuid primary key default gen_random_uuid(), request_id uuid not null unique, actor_id uuid not null references public.ruono_staff_members(user_id), amount_kobo bigint not null check(amount_kobo between 1 and 100000000000), category text not null check(char_length(category) between 1 and 80), description text not null check(char_length(description) between 3 and 500), payment_method text not null check(payment_method in ('cash','transfer','card')), status text not null default 'pending' check(status in ('pending','approved','rejected')), created_at timestamptz not null default now(), reviewer_id uuid references public.ruono_staff_members(user_id), reviewed_at timestamptz, review_note text, check((status='pending' and reviewer_id is null and reviewed_at is null) or (status<>'pending' and reviewer_id is not null and reviewed_at is not null)));
alter table public.ruono_expenses enable row level security;
revoke all on public.ruono_expenses from public,anon,authenticated;
grant select,insert,update on public.ruono_expenses to service_role;
revoke delete,truncate on public.ruono_expenses from service_role;
create function public.ruono_review_expense(p_actor uuid,p_id uuid,p_status text,p_note text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare e public.ruono_expenses%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_status is null or p_status not in ('approved','rejected') or p_note is null or char_length(trim(p_note)) not between 3 and 500 then raise exception 'Invalid review'; end if;
update public.ruono_expenses set status=p_status,reviewer_id=p_actor,reviewed_at=now(),review_note=trim(p_note) where id=p_id and status='pending' returning * into e;
if not found then return null; end if;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'expense_review','expense',p_id::text,jsonb_build_object('status',p_status));
return to_jsonb(e);
end; $$;
revoke all on function public.ruono_review_expense(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.ruono_review_expense(uuid,uuid,text,text) to service_role;
