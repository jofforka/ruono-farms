create table public.ruono_profit_review_voids(review_id uuid primary key references public.ruono_profit_reviews(id),actor_id uuid not null references public.ruono_staff_members(user_id),reason text not null check(char_length(trim(reason)) between 3 and 500),created_at timestamptz not null default now());
alter table public.ruono_profit_review_voids enable row level security;
revoke all on public.ruono_profit_review_voids from public,anon,authenticated,service_role;
grant select,insert on public.ruono_profit_review_voids to service_role;
alter table public.ruono_profit_reviews drop constraint ruono_profit_reviews_channel_transaction_id_key;
CREATE OR REPLACE FUNCTION public.ruono_earnings_register(p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare d jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into d from (select r.id,r.channel,r.transaction_id,r.net_profit_kobo::text,r.review_reference,r.note,r.created_at, (not exists(select 1 from public.ruono_profit_review_voids v where v.review_id=r.id) and r.snapshot=public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id)) as current_basis,coalesce((select jsonb_agg(jsonb_build_object('agreement_id',e.agreement_id,'reference',a.reference,'amount_kobo',e.amount_kobo::text,'share_bps',e.share_bps)) from public.ruono_earnings_entries e join public.ruono_investor_agreements a on a.id=e.agreement_id where e.review_id=r.id),'[]'::jsonb) earnings from public.ruono_profit_reviews r order by r.created_at desc limit 100) x;
return d;
end $function$
;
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
;
CREATE OR REPLACE FUNCTION public.ruono_payout_register(p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare d jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into d from (select e.id,e.agreement_id,e.amount_kobo::text,e.created_at,a.reference,a.payout_cadence,r.channel,r.transaction_id,(not exists(select 1 from public.ruono_profit_review_voids v where v.review_id=r.id) and r.snapshot=public.ruono_profit_review_basis(p_actor,r.channel,r.transaction_id)) current_basis,p.id payout_id,p.status,p.paid_reference,p.paid_at from public.ruono_earnings_entries e join public.ruono_profit_reviews r on r.id=e.review_id join public.ruono_investor_agreements a on a.id=e.agreement_id left join public.ruono_earnings_payouts p on p.earning_id=e.id order by e.created_at desc limit 100) x;
return d;
end $function$
;
CREATE OR REPLACE FUNCTION public.ruono_record_profit_review(p_actor uuid, p_id uuid, p_channel text, p_transaction text, p_expected jsonb, p_reference text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare b jsonb; old public.ruono_profit_reviews%rowtype; c jsonb;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_id is null or p_reference is null or char_length(trim(p_reference)) not between 3 and 200 or p_note is null or char_length(trim(p_note)) not between 3 and 500 then raise exception 'Cost completeness evidence required';end if;
perform pg_advisory_xact_lock(hashtextextended(p_channel||':'||p_transaction,99));
select * into old from public.ruono_profit_reviews where id=p_id;
if found then if (old.actor_id,old.channel,old.transaction_id,old.snapshot,old.review_reference,old.note) is distinct from (p_actor,p_channel,p_transaction,p_expected,trim(p_reference),trim(p_note)) then raise exception 'Request conflict';end if;return jsonb_build_object('id',old.id,'status','review_recorded');end if;
if exists(select 1 from public.ruono_profit_reviews r where r.channel=p_channel and r.transaction_id=p_transaction and not exists(select 1 from public.ruono_profit_review_voids v where v.review_id=r.id)) then raise exception 'Existing review must be voided before replacement';end if;
b:=public.ruono_profit_review_basis(p_actor,p_channel,p_transaction);
if b is distinct from p_expected then raise exception 'Financial records changed; refresh review';end if;
if jsonb_array_length(b->'blockers')<>0 or b->>'net_after_recorded_costs_kobo' is null then raise exception 'Financial review blocked';end if;
insert into public.ruono_profit_reviews(id,channel,transaction_id,actor_id,snapshot,net_profit_kobo,review_reference,note) values(p_id,p_channel,p_transaction,p_actor,b,(b->>'net_after_recorded_costs_kobo')::numeric,trim(p_reference),trim(p_note));
for c in select value from jsonb_array_elements(b->'candidates') loop
insert into public.ruono_earnings_entries(review_id,agreement_id,share_bps,amount_kobo) values(p_id,(c->>'agreement_id')::uuid,(c->>'share_bps')::integer,(c->>'amount_kobo')::numeric);end loop;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'profit_review_recorded','transaction',p_transaction,jsonb_build_object('review_id',p_id,'channel',p_channel,'note',trim(p_note)));
return jsonb_build_object('id',p_id,'status','review_recorded');
end $function$
;
create function public.ruono_void_profit_review(p_actor uuid,p_id uuid,p_reason text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ruono_profit_reviews%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
if p_reason is null or char_length(trim(p_reason)) not between 3 and 500 then raise exception 'Reason required';end if;
select * into strict r from public.ruono_profit_reviews where id=p_id;
perform pg_advisory_xact_lock(hashtextextended(r.channel||':'||r.transaction_id,99));
if exists(select 1 from public.ruono_profit_review_voids where review_id=p_id) then return jsonb_build_object('id',p_id,'status','voided');end if;
if exists(select 1 from public.ruono_earnings_payouts p join public.ruono_earnings_entries e on e.id=p.earning_id where e.review_id=p_id and p.status in ('requested','approved','paid')) then raise exception 'Cancel unpaid payouts first; paid payouts require an accounting adjustment';end if;
insert into public.ruono_profit_review_voids(review_id,actor_id,reason) values(p_id,p_actor,trim(p_reason));
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'profit_review_voided','transaction',r.transaction_id,jsonb_build_object('review_id',p_id,'reason',trim(p_reason)));
return jsonb_build_object('id',p_id,'status','voided');
end $$;
revoke all on function public.ruono_void_profit_review(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.ruono_void_profit_review(uuid,uuid,text) to service_role;