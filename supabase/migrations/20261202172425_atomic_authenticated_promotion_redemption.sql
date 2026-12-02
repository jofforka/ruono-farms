create table public.ruono_promotions (
 id uuid primary key, code text not null unique check(code ~ '^[A-Z0-9-]{3,32}$'), kind text not null check(kind in ('fixed','percentage','free_delivery')), value bigint not null,
 minimum_kobo bigint not null default 0 check(minimum_kobo between 0 and 100000000000),
 starts_at timestamptz not null, ends_at timestamptz not null check(ends_at>starts_at),
 max_uses integer not null check(max_uses between 1 and 1000000), per_customer integer not null check(per_customer between 1 and 1000 and per_customer<=max_uses),
 active boolean not null default false, created_by uuid not null references public.ruono_staff_members(user_id),created_at timestamptz not null default now(),
 check((kind='fixed' and value between 1 and 100000000000) or (kind='percentage' and value between 1 and 10000) or (kind='free_delivery' and value=0))
);
create table public.ruono_promotion_redemptions(
 order_id text primary key references public.ruono_orders(id), promotion_id uuid not null references public.ruono_promotions(id),
 customer_id uuid not null references auth.users(id), discount_kobo bigint not null check(discount_kobo>0),created_at timestamptz not null default now()
);
create index ruono_promotion_redemption_usage on public.ruono_promotion_redemptions(promotion_id,customer_id);
alter table public.ruono_promotions enable row level security;
alter table public.ruono_promotion_redemptions enable row level security;
revoke all on public.ruono_promotions,public.ruono_promotion_redemptions from public,anon,authenticated,service_role;
grant select,insert,update on public.ruono_promotions to service_role;
grant select,insert on public.ruono_promotion_redemptions to service_role;
create function public.ruono_create_promotion(p_actor uuid,p_id uuid,p_code text,p_kind text,p_value bigint,p_min bigint,p_start timestamptz,p_end timestamptz,p_max integer,p_per integer) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ruono_promotions%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
insert into public.ruono_promotions(id,code,kind,value,minimum_kobo,starts_at,ends_at,max_uses,per_customer,created_by) values(p_id,upper(trim(p_code)),p_kind,p_value,p_min,p_start,p_end,p_max,p_per,p_actor) on conflict(id) do nothing returning * into r;
if found then insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'promotion_draft','promotion',p_id::text,jsonb_build_object('code',r.code));
else select * into strict r from public.ruono_promotions where id=p_id;
if (r.code,r.kind,r.value,r.minimum_kobo,r.starts_at,r.ends_at,r.max_uses,r.per_customer,r.created_by) is distinct from (upper(trim(p_code)),p_kind,p_value,p_min,p_start,p_end,p_max,p_per,p_actor) then raise exception 'Request conflict';end if;end if;
return to_jsonb(r)-'created_by';
end $$;
create function public.ruono_set_promotion_active(p_actor uuid,p_id uuid,p_active boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.ruono_promotions%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied';end if;
select * into strict r from public.ruono_promotions where id=p_id for update;
if p_active and r.ends_at<=now() then raise exception 'Promotion expired';end if;
if r.active is distinct from p_active then
update public.ruono_promotions set active=p_active where id=p_id returning * into r;
insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'promotion_status','promotion',p_id::text,jsonb_build_object('active',p_active));end if;
return to_jsonb(r)-'created_by';
end $$;
create function public.ruono_promotion_quote(p_code text,p_customer uuid,p_subtotal bigint,p_delivery bigint) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare r public.ruono_promotions%rowtype; used bigint; personal bigint; discount bigint;
begin
if p_customer is null or p_subtotal is null or p_subtotal<=0 or p_delivery is null or p_delivery<0 then return null;end if;
select * into r from public.ruono_promotions where code=upper(trim(p_code)) and active and starts_at<=now() and ends_at>now();
if not found or p_subtotal<r.minimum_kobo then return null;end if;
select count(*),count(*) filter(where x.customer_id=p_customer) into used,personal from public.ruono_promotion_redemptions x join public.ruono_orders o on o.id=x.order_id where x.promotion_id=r.id and o.status<>'cancelled';
if used>=r.max_uses or personal>=r.per_customer then return null;end if;
discount:=case r.kind when 'fixed' then least(r.value,p_subtotal) when 'percentage' then floor(p_subtotal::numeric*r.value/10000)::bigint else p_delivery end;
discount:=least(discount,p_subtotal+p_delivery-1);
if discount<=0 then return null;end if;
return jsonb_build_object('id',r.id,'code',r.code,'discountKobo',discount,'kind',r.kind);
end $$;
create function public.ruono_place_promoted_order(p_revision integer,p_next jsonb,p_order text,p_request uuid,p_hash text,p_data jsonb,p_customer uuid,p_code text) returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ruono_catalogue%rowtype; q jsonb; sub bigint; delivery bigint; discount bigint;
begin
select * into strict c from public.ruono_catalogue where id=1 for update;
if c.revision is distinct from p_revision then return false;end if;
perform 1 from public.ruono_promotions where code=upper(trim(p_code)) for update;
sub:=(p_data->>'subtotalKobo')::bigint;delivery:=(p_data->>'deliveryKobo')::bigint;
q:=public.ruono_promotion_quote(p_code,p_customer,sub,delivery);
if q is null then raise exception 'ruono_promotion_unavailable';end if;
discount:=(q->>'discountKobo')::bigint;
if (p_data->>'discountKobo')::bigint is distinct from discount or (p_data->>'totalKobo')::bigint is distinct from sub+delivery-discount or p_data->'promotion' is distinct from q then raise exception 'ruono_promotion_unavailable';end if;
if not public.ruono_place_customer_order(p_revision,p_next,p_order,p_request,p_hash,p_data,p_customer) then return false;end if;
insert into public.ruono_promotion_redemptions(order_id,promotion_id,customer_id,discount_kobo) values(p_order,(q->>'id')::uuid,p_customer,discount);
return true;
end $$;
revoke all on function public.ruono_create_promotion(uuid,uuid,text,text,bigint,bigint,timestamptz,timestamptz,integer,integer),public.ruono_set_promotion_active(uuid,uuid,boolean),public.ruono_promotion_quote(text,uuid,bigint,bigint),public.ruono_place_promoted_order(integer,jsonb,text,uuid,text,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.ruono_create_promotion(uuid,uuid,text,text,bigint,bigint,timestamptz,timestamptz,integer,integer),public.ruono_set_promotion_active(uuid,uuid,boolean),public.ruono_promotion_quote(text,uuid,bigint,bigint),public.ruono_place_promoted_order(integer,jsonb,text,uuid,text,jsonb,uuid,text) to service_role;