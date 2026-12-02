create table public.ruono_market_requests (
 id uuid primary key,
 access_token uuid not null unique,
 name text not null check(char_length(name) between 1 and 120),
 email text not null check(char_length(email) between 3 and 254),
 phone text not null check(char_length(phone)<=30),
 locality text not null check(char_length(locality) between 2 and 200),
 shopping_list text not null check(char_length(shopping_list) between 3 and 4000),
 status text not null default 'submitted' check(status in ('submitted','quoted','accepted','declined','preparing','delivered')),
 quote_items text check(char_length(quote_items)<=4000),
 goods_kobo bigint check(goods_kobo between 1 and 100000000000),
 delivery_kobo bigint check(delivery_kobo between 0 and 100000000000),
 quote_expires timestamptz,
 quoted_by uuid references public.ruono_staff_members(user_id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.ruono_market_requests enable row level security;
revoke all on public.ruono_market_requests from public,anon,authenticated,service_role;
grant select,insert,update on public.ruono_market_requests to service_role;
create table public.ruono_market_mail (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.ruono_market_requests(id), kind text not null check(kind in ('admin_notice','customer_quote')),
 state text not null default 'pending' check(state in ('pending','sending','sent','failed')), attempts int not null default 0, lease_until timestamptz, provider_id text, updated_at timestamptz not null default now(),
 unique(request_id,kind)
);
alter table public.ruono_market_mail enable row level security;
revoke all on public.ruono_market_mail from public,anon,authenticated,service_role;
grant select,insert,update on public.ruono_market_mail to service_role;
create table public.ruono_market_rate (client_hash text not null,bucket timestamptz not null,count integer not null,primary key(client_hash,bucket));
alter table public.ruono_market_rate enable row level security;
revoke all on public.ruono_market_rate from public,anon,authenticated,service_role;
grant select,insert,update on public.ruono_market_rate to service_role;
create function public.ruono_submit_market(p_id uuid,p_token uuid,p_name text,p_email text,p_phone text,p_locality text,p_list text,p_client text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ruono_market_requests%rowtype; n integer;
begin
if p_id is null or p_token is null or p_client is null or length(p_client)<>64 or p_name is null or char_length(trim(p_name)) not between 1 and 120 or p_email is null or char_length(p_email) not between 3 and 254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or p_phone is null or char_length(p_phone)>30 or p_locality is null or char_length(trim(p_locality)) not between 2 and 200 or p_list is null or char_length(trim(p_list)) not between 3 and 4000 then raise exception 'Invalid market request'; end if;
insert into public.ruono_market_rate(client_hash,bucket,count) values(p_client,date_trunc('hour',now()),1) on conflict(client_hash,bucket) do update set count=ruono_market_rate.count+1 returning count into n;
if n>8 then return jsonb_build_object('limited',true); end if;
insert into public.ruono_market_requests(id,access_token,name,email,phone,locality,shopping_list) values(p_id,p_token,trim(p_name),lower(trim(p_email)),trim(p_phone),trim(p_locality),trim(p_list)) on conflict(id) do nothing returning * into r;
if not found then select * into strict r from public.ruono_market_requests where id=p_id;
if (r.access_token,r.name,r.email,r.phone,r.locality,r.shopping_list) is distinct from (p_token,trim(p_name),lower(trim(p_email)),trim(p_phone),trim(p_locality),trim(p_list)) then raise exception 'Request conflict'; end if;
end if;
insert into public.ruono_market_mail(request_id,kind) values(p_id,'admin_notice') on conflict(request_id,kind) do nothing;
return jsonb_build_object('id',r.id,'status',r.status);
end $$;
create function public.ruono_quote_market(p_actor uuid,p_id uuid,p_items text,p_goods bigint,p_delivery bigint,p_expiry timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ruono_market_requests%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_items is null or char_length(trim(p_items)) not between 3 and 4000 or p_goods is null or p_goods not between 1 and 100000000000 or p_delivery is null or p_delivery not between 0 and 100000000000 or p_expiry is null or p_expiry<=now() or p_expiry>now()+interval '30 days' then raise exception 'Invalid quotation'; end if;
select * into strict r from public.ruono_market_requests where id=p_id for update;
if r.status='submitted' then
update public.ruono_market_requests set status='quoted',quote_items=trim(p_items),goods_kobo=p_goods,delivery_kobo=p_delivery,quote_expires=p_expiry,quoted_by=p_actor,updated_at=now() where id=p_id returning * into r;
insert into public.ruono_market_mail(request_id,kind) values(p_id,'customer_quote');
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'market_quote','market_request',p_id::text,jsonb_build_object('goods_kobo',p_goods,'delivery_kobo',p_delivery));
elsif r.status<>'quoted' or (r.quote_items,r.goods_kobo,r.delivery_kobo,r.quote_expires,r.quoted_by) is distinct from (trim(p_items),p_goods,p_delivery,p_expiry,p_actor) then raise exception 'Quote already issued'; end if;
return jsonb_build_object('id',r.id,'status',r.status);
end $$;
create function public.ruono_market_customer(p_id uuid,p_token uuid,p_decision text default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ruono_market_requests%rowtype;
begin
select * into r from public.ruono_market_requests where id=p_id and access_token=p_token for update;
if not found then return null; end if;
if p_decision is not null then
 if p_decision not in ('accepted','declined') then raise exception 'Invalid decision'; end if;
 if r.status<>p_decision then
 if r.status<>'quoted' or r.quote_expires<=now() then raise exception 'Quote unavailable or expired'; end if;
 update public.ruono_market_requests set status=p_decision,updated_at=now() where id=p_id returning * into r;
 end if;
end if;
return jsonb_build_object('id',r.id,'status',r.status,'shopping_list',r.shopping_list,'quote_items',r.quote_items,'goods_kobo',r.goods_kobo,'delivery_kobo',r.delivery_kobo,'quote_expires',r.quote_expires);
end $$;
create function public.ruono_market_fulfil(p_actor uuid,p_id uuid,p_status text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ruono_market_requests%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
select * into strict r from public.ruono_market_requests where id=p_id for update;
if p_status not in ('preparing','delivered') or p_status is null then raise exception 'Invalid status'; end if;
if r.status=p_status then return jsonb_build_object('id',r.id,'status',r.status); end if;
if not ((r.status='accepted' and p_status='preparing') or (r.status='preparing' and p_status='delivered')) then raise exception 'Customer acceptance required'; end if;
update public.ruono_market_requests set status=p_status,updated_at=now() where id=p_id;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'market_'||p_status,'market_request',p_id::text,'{}');
return jsonb_build_object('id',p_id,'status',p_status);
end $$;
create function public.ruono_claim_market_mail(p_id uuid,p_kind text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare m public.ruono_market_mail%rowtype; r public.ruono_market_requests%rowtype;
begin
update public.ruono_market_mail set state='sending',attempts=attempts+1,lease_until=now()+interval '2 minutes',updated_at=now() where request_id=p_id and kind=p_kind and (state in ('pending','failed') or (state='sending' and lease_until<now())) and attempts<5 returning * into m;
if not found then return null; end if;
select * into strict r from public.ruono_market_requests where id=p_id;
return jsonb_build_object('mail',to_jsonb(m),'request',to_jsonb(r));
end $$;
create function public.ruono_finish_market_mail(p_id uuid,p_attempt integer,p_provider text) returns void language sql security invoker set search_path='' as $$
update public.ruono_market_mail set state=case when p_provider is null then 'failed' else 'sent' end,provider_id=p_provider,lease_until=null,updated_at=now() where id=p_id and attempts=p_attempt and state='sending'
$$;
revoke all on function public.ruono_submit_market(uuid,uuid,text,text,text,text,text,text),public.ruono_quote_market(uuid,uuid,text,bigint,bigint,timestamptz),public.ruono_market_customer(uuid,uuid,text),public.ruono_market_fulfil(uuid,uuid,text),public.ruono_claim_market_mail(uuid,text),public.ruono_finish_market_mail(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.ruono_submit_market(uuid,uuid,text,text,text,text,text,text),public.ruono_quote_market(uuid,uuid,text,bigint,bigint,timestamptz),public.ruono_market_customer(uuid,uuid,text),public.ruono_market_fulfil(uuid,uuid,text),public.ruono_claim_market_mail(uuid,text),public.ruono_finish_market_mail(uuid,integer,text) to service_role;
