begin;
create table public.sale_cost_analyses (
 id uuid primary key, invoice text not null, purchase_order text not null,
 customer text not null, dated date not null, stage text not null check(stage in ('prevista','realizada')),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 updated_at timestamptz not null default now()
);
create index sale_cost_analyses_date on public.sale_cost_analyses(dated desc,id);
alter table public.sale_cost_analyses enable row level security;
revoke all on public.sale_cost_analyses from public,anon,authenticated;
grant select,insert,update on public.sale_cost_analyses to service_role;
alter table public.product_price_history add column analysis_id uuid references public.sale_cost_analyses(id);
create index product_price_history_analysis on public.product_price_history(analysis_id);

create function public.hst_save_sale_analysis(p_id uuid,p_payload jsonb) returns uuid
language plpgsql security invoker set search_path=public,pg_temp as $$
declare r jsonb;
begin
 if p_payload->>'id' is distinct from p_id::text or jsonb_typeof(p_payload->'lines') is distinct from 'array'
   or jsonb_array_length(p_payload->'lines') not between 1 and 500 then raise exception 'Invalid analysis'; end if;
 -- Serializes repeat saves of this document, including first-time concurrent requests.
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 insert into public.sale_cost_analyses(id,invoice,purchase_order,customer,dated,stage,payload)
 values(p_id,p_payload->>'invoice',p_payload->>'purchase_order',p_payload->>'customer',(p_payload->>'dated')::date,p_payload->>'stage',p_payload)
 on conflict(id) do update set invoice=excluded.invoice,purchase_order=excluded.purchase_order,customer=excluded.customer,
 dated=excluded.dated,stage=excluded.stage,payload=excluded.payload,updated_at=now();
 for r in select value from jsonb_array_elements(p_payload->'lines') loop
   insert into public.product_price_history(id,product,details,group_key,supplier,reference,dated,unit,pack,qty,buy,sell,buy_vat,sell_vat,credit,extra,availability,status,analysis_id)
   values((r->>'id')::uuid,r->>'product',r->>'details',r->>'group_key',r->>'supplier',r->>'reference',(r->>'dated')::date,r->>'unit',
     (r->>'pack')::numeric,(r->>'qty')::numeric,(r->>'buy')::numeric,(r->>'sell')::numeric,(r->>'buy_vat')::numeric,(r->>'sell_vat')::numeric,
     (r->>'credit')::numeric,(r->>'extra')::numeric,r->>'availability',r->>'status',p_id)
   on conflict(id) do update set product=excluded.product,details=excluded.details,group_key=excluded.group_key,supplier=excluded.supplier,
     reference=excluded.reference,dated=excluded.dated,unit=excluded.unit,pack=excluded.pack,qty=excluded.qty,buy=excluded.buy,sell=excluded.sell,
     buy_vat=excluded.buy_vat,sell_vat=excluded.sell_vat,credit=excluded.credit,extra=excluded.extra,availability=excluded.availability,status=excluded.status
   where product_price_history.analysis_id=p_id;
   if not found then raise exception 'Product belongs to a different source'; end if;
 end loop;
 delete from public.product_price_history where analysis_id=p_id
 and id not in(select (value->>'id')::uuid from jsonb_array_elements(p_payload->'lines'));
 return p_id;
end;
$$;
revoke all on function public.hst_save_sale_analysis(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hst_save_sale_analysis(uuid,jsonb) to service_role;
-- This server-only RPC replaces just this analysis's comparison rows atomically.
grant delete on public.product_price_history to service_role;
commit;
