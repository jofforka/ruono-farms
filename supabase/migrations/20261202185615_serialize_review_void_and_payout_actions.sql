CREATE OR REPLACE FUNCTION public.ruono_payout_action(p_actor uuid, p_id uuid, p_earning uuid, p_action text, p_note text, p_reference text DEFAULT NULL::text, p_paid_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare e public.ruono_earnings_entries%rowtype; r public.ruono_profit_reviews%rowtype; p public.ruono_earnings_payouts%rowtype; a public.ruono_investor_agreements%rowtype; due date; today date:=(now() at time zone 'Africa/Lagos')::date;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_id is null or p_earning is null or p_action is null or p_action not in ('request','approve','record_paid','cancel') or p_note is null or char_length(trim(p_note)) not between 3 and 500 then raise exception 'Invalid payout action';end if;
select * into strict e from public.ruono_earnings_entries where id=p_earning;
select * into strict r from public.ruono_profit_reviews where id=e.review_id;
select * into strict a from public.ruono_investor_agreements where id=e.agreement_id;
perform pg_advisory_xact_lock(hashtextextended(r.channel||':'||r.transaction_id,99));
perform pg_advisory_xact_lock(hashtextextended(p_earning::text,87));
select * into p from public.ruono_earnings_payouts where earning_id=p_earning for update;
if found and p.id<>p_id then raise exception 'Payout reference conflict';end if;
if p_action='request' and p.id is not null then return to_jsonb(p);end if;
if p_action='approve' and p.status='approved' and p.approval_by=p_actor and p.approval_note=trim(p_note) then return to_jsonb(p);end if;
if p_action='record_paid' and p.status='paid' and p.recorded_by=p_actor and p.paid_reference=trim(p_reference) and p.paid_at=p_paid_at then return to_jsonb(p);end if;
if p_action='cancel' and p.status='cancelled' then return to_jsonb(p);end if;
if p_action<>'cancel' then
 if exists(select 1 from public.ruono_profit_review_voids v where v.review_id=r.id) or e.amount_kobo<=0 or r.snapshot is distinct from public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id) then raise exception 'Earnings basis changed or unavailable';end if;
 due:=case a.payout_cadence when 'monthly' then (date_trunc('month',(r.snapshot->>'sale_date')::date::timestamp)+interval '1 month')::date when 'quarterly' then (date_trunc('quarter',(r.snapshot->>'sale_date')::date::timestamp)+interval '3 months')::date when 'annual' then (date_trunc('year',(r.snapshot->>'sale_date')::date::timestamp)+interval '1 year')::date else (r.snapshot->>'sale_date')::date end;
 if today<due then raise exception 'Payout period not yet due';end if;
end if;
if p_action='request' then
insert into public.ruono_earnings_payouts(id,earning_id,requested_by,amount_kobo) values(p_id,p_earning,p_actor,e.amount_kobo) returning * into p;
elsif p_action='approve' and p.status='requested' then
if p_actor=p.requested_by or p_actor=r.actor_id then raise exception 'Independent payout reviewer required';end if;
update public.ruono_earnings_payouts set status='approved',approval_by=p_actor,approved_at=now(),approval_note=trim(p_note) where id=p_id returning * into p;
elsif p_action='record_paid' and p.status='approved' then
if p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_paid_at is null or p_paid_at<p.approved_at or p_paid_at>now() then raise exception 'Valid external payout evidence required';end if;
update public.ruono_earnings_payouts set status='paid',paid_reference=trim(p_reference),paid_at=p_paid_at,recorded_by=p_actor where id=p_id returning * into p;
elsif p_action='cancel' and p.status in ('requested','approved') then
update public.ruono_earnings_payouts set status='cancelled' where id=p_id returning * into p;
else raise exception 'Invalid payout state';end if;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'payout_'||p_action,'earnings_payout',p_id::text,jsonb_build_object('earning_id',p_earning,'amount_kobo',p.amount_kobo,'note',trim(p_note)));
return to_jsonb(p);
end $function$
