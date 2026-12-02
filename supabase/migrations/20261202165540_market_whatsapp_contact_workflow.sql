alter table public.ruono_market_requests alter column email drop not null;
CREATE OR REPLACE FUNCTION public.ruono_submit_market(p_id uuid, p_token uuid, p_name text, p_email text, p_phone text, p_locality text, p_list text, p_client text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.ruono_market_requests%rowtype; n integer;
begin
if p_id is null or p_token is null or p_client is null or length(p_client)<>64 or p_name is null or char_length(trim(p_name)) not between 1 and 120 or p_email is not null or p_phone is null or p_phone !~ '^[1-9][0-9]{7,14}$' or p_locality is null or char_length(trim(p_locality)) not between 2 and 200 or p_list is null or char_length(trim(p_list)) not between 3 and 4000 then raise exception 'Invalid market request'; end if;
insert into public.ruono_market_rate(client_hash,bucket,count) values(p_client,date_trunc('hour',now()),1) on conflict(client_hash,bucket) do update set count=ruono_market_rate.count+1 returning count into n;
if n>8 then return jsonb_build_object('limited',true); end if;
insert into public.ruono_market_requests(id,access_token,name,email,phone,locality,shopping_list) values(p_id,p_token,trim(p_name),lower(trim(p_email)),trim(p_phone),trim(p_locality),trim(p_list)) on conflict(id) do nothing returning * into r;
if not found then select * into strict r from public.ruono_market_requests where id=p_id;
if (r.access_token,r.name,r.email,r.phone,r.locality,r.shopping_list) is distinct from (p_token,trim(p_name),lower(trim(p_email)),trim(p_phone),trim(p_locality),trim(p_list)) then raise exception 'Request conflict'; end if;
end if;

return jsonb_build_object('id',r.id,'status',r.status);
end $function$
;
CREATE OR REPLACE FUNCTION public.ruono_quote_market(p_actor uuid, p_id uuid, p_items text, p_goods bigint, p_delivery bigint, p_expiry timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.ruono_market_requests%rowtype;
begin
if not exists(select 1 from public.ruono_staff_members where user_id=p_actor and active and role in ('owner','super_admin')) then raise exception 'Access denied'; end if;
if p_items is null or char_length(trim(p_items)) not between 3 and 4000 or p_goods is null or p_goods not between 1 and 100000000000 or p_delivery is null or p_delivery not between 0 and 100000000000 or p_expiry is null or p_expiry<=now() or p_expiry>now()+interval '30 days' then raise exception 'Invalid quotation'; end if;
select * into strict r from public.ruono_market_requests where id=p_id for update;
if r.status='submitted' then
update public.ruono_market_requests set status='quoted',quote_items=trim(p_items),goods_kobo=p_goods,delivery_kobo=p_delivery,quote_expires=p_expiry,quoted_by=p_actor,updated_at=now() where id=p_id returning * into r;

insert into public.ruono_business_audit(actor_id,action,entity_type,entity_id,details) values(p_actor,'market_quote','market_request',p_id::text,jsonb_build_object('goods_kobo',p_goods,'delivery_kobo',p_delivery));
elsif r.status<>'quoted' or (r.quote_items,r.goods_kobo,r.delivery_kobo,r.quote_expires,r.quoted_by) is distinct from (trim(p_items),p_goods,p_delivery,p_expiry,p_actor) then raise exception 'Quote already issued'; end if;
return jsonb_build_object('id',r.id,'status',r.status);
end $function$
;
revoke execute on function public.ruono_claim_market_mail(uuid,text),public.ruono_finish_market_mail(uuid,integer,text) from service_role;