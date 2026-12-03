-- Keep the original role consolidation atomic when replayed by the CLI.
begin;
lock table public.ruono_staff_members in access exclusive mode; do $$ begin if exists (select 1 from public.ruono_staff_members where role in ('sales','inventory','finance','dispatch')) then raise exception 'Existing staff require explicit permission migration'; end if; end $$; alter table public.ruono_staff_members drop constraint ruono_staff_members_role_check; alter table public.ruono_staff_members add constraint ruono_staff_members_role_check check (role in ('super_admin','owner','operations_staff'));
commit;
