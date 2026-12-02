create schema if not exists ruono_private;
revoke all on schema ruono_private from public,anon,authenticated;
grant usage on schema ruono_private to service_role;
create function ruono_private.verified_beneficiary(p_actor uuid,p_email text) returns uuid language plpgsql stable security definer set search_path='' as $$
declare beneficiary uuid;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
select id into strict beneficiary from auth.users where lower(email)=lower(trim(p_email)) and email_confirmed_at is not null;
return beneficiary;
exception when no_data_found or too_many_rows then raise exception 'Verified beneficiary account unavailable';
end $$;
revoke all on function ruono_private.verified_beneficiary(uuid,text) from public,anon,authenticated;
grant execute on function ruono_private.verified_beneficiary(uuid,text) to service_role;
create unique index ruono_agreement_reference_unique on public.ruono_investor_agreements(lower(trim(reference)));
create function public.ruono_create_investor_draft(p_actor uuid,p_id uuid,p_email text,p_type text,p_capital bigint,p_bps integer,p_start date,p_end date,p_cadence text,p_reference text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare beneficiary uuid; a public.ruono_investor_agreements%rowtype;
begin
if p_id is null or p_email is null or length(p_email)>254 or p_type is null or p_type not in ('capital','strategic_partner') or p_capital is null or p_capital<0 or p_capital>100000000000000 or (p_type='capital' and p_capital=0) or p_bps is null or p_bps not between 1 and 10000 or p_start is null or p_end<p_start or p_cadence is null or p_cadence not in ('monthly','quarterly','annual','manual') or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 then raise exception 'Invalid draft terms'; end if;
beneficiary:=ruono_private.verified_beneficiary(p_actor,p_email);
insert into public.ruono_investor_agreements(id,beneficiary_id,agreement_type,capital_kobo,share_bps,effective_from,effective_until,payout_cadence,reference,created_by)
values(p_id,beneficiary,p_type,p_capital,p_bps,p_start,p_end,p_cadence,trim(p_reference),p_actor) on conflict(id) do nothing returning * into a;
if found then
 insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'agreement_draft','agreement',p_id::text,jsonb_build_object('type',p_type));
else
 select * into strict a from public.ruono_investor_agreements where id=p_id;
 if (a.beneficiary_id,a.agreement_type,a.capital_kobo,a.share_bps,a.effective_from,a.effective_until,a.payout_cadence,a.reference,a.created_by) is distinct from (beneficiary,p_type,p_capital,p_bps,p_start,p_end,p_cadence,trim(p_reference),p_actor) then raise exception 'Draft request conflict'; end if;
end if;
return to_jsonb(a)-'beneficiary_id'-'created_by';
end $$;
create function public.ruono_withdraw_investor_draft(p_actor uuid,p_id uuid,p_reason text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.ruono_investor_agreements%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then raise exception 'Invalid withdrawal reason'; end if;
select * into strict a from public.ruono_investor_agreements where id=p_id for update;
if a.status='withdrawn' then return to_jsonb(a)-'beneficiary_id'-'created_by'; end if;
if a.status<>'draft' then raise exception 'Only drafts may be withdrawn'; end if;
update public.ruono_investor_agreements set status='withdrawn' where id=p_id returning * into a;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'agreement_withdrawn','agreement',p_id::text,jsonb_build_object('reason',trim(p_reason)));
return to_jsonb(a)-'beneficiary_id'-'created_by';
end $$;
revoke all on function public.ruono_create_investor_draft(uuid,uuid,text,text,bigint,integer,date,date,text,text),public.ruono_withdraw_investor_draft(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.ruono_create_investor_draft(uuid,uuid,text,text,bigint,integer,date,date,text,text),public.ruono_withdraw_investor_draft(uuid,uuid,text) to service_role;
