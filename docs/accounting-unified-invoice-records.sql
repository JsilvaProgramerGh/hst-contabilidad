begin;

-- Cost analyses link to the canonical sales ledger record (or old invoice row).
alter table public.sale_cost_analyses
  add column if not exists account_sale_id uuid references public.account_sales(id),
  add column if not exists legacy_sale_id bigint references public.facturas(id);
create index if not exists sale_cost_analyses_account_sale_idx
  on public.sale_cost_analyses(account_sale_id) where account_sale_id is not null;
create index if not exists sale_cost_analyses_legacy_sale_idx
  on public.sale_cost_analyses(legacy_sale_id) where legacy_sale_id is not null;

-- Re-importing an already saved supplier invoice adds only missing detail lines.
create or replace function public.hst_account_purchase_batch(p_id uuid, p_data jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  previous jsonb;
  entry jsonb;
  line_no integer := 0;
  line_qty numeric(14,4);
  line_gross numeric(14,2);
  line_vat numeric(14,2);
  line_eligible numeric(7,4);
  line_reference text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select payload into previous from public.account_requests where id = p_id;
  if found then
    if previous <> p_data then
      raise exception 'La solicitud ya se usó con otros datos.' using errcode = 'P0001';
    end if;
    return;
  end if;

  if p_data->>'action' <> 'purchase_batch'
     or coalesce(btrim(p_data->>'supplier'), '') = ''
     or coalesce(btrim(p_data->>'reference'), '') = ''
     or p_data->>'kind' not in ('producto','gasto')
     or jsonb_typeof(p_data->'lines') is distinct from 'array'
     or jsonb_array_length(p_data->'lines') not between 1 and 200 then
    raise exception 'Revisa los datos de la compra y sus productos.' using errcode = 'P0001';
  end if;

  insert into public.account_requests(id, payload) values (p_id, p_data);
  for entry in select value from jsonb_array_elements(p_data->'lines') loop
    line_no := line_no + 1;
    line_qty := nullif(entry->>'qty','')::numeric;
    line_gross := nullif(entry->>'gross','')::numeric;
    line_vat := nullif(entry->>'vat','')::numeric;
    line_eligible := nullif(entry->>'eligible','')::numeric;
    line_reference := coalesce(nullif(btrim(entry->>'line_reference'),''), line_no::text);

    if coalesce(btrim(entry->>'description'),'') = '' or line_qty is null or line_qty <= 0
       or line_gross is null or line_gross < 0 or line_vat < 0 or line_vat > line_gross
       or line_eligible < 0 or line_eligible > 100 then
      raise exception 'Revisa la descripción, cantidad, costo e IVA de cada producto.' using errcode = 'P0001';
    end if;

    insert into public.account_purchases(
     id, kind, supplier, supplier_ruc, reference, line_reference, description, issued, qty, gross, vat, eligible, pdf_path
    ) values (
      gen_random_uuid(), p_data->>'kind', btrim(p_data->>'supplier'), nullif(btrim(p_data->>'supplier_ruc'),''), btrim(p_data->>'reference'), line_reference,
      btrim(entry->>'description'), (p_data->>'issued')::date, line_qty, line_gross, line_vat, line_eligible, p_data->>'pdf_path'
    )
    on conflict on constraint account_purchases_supplier_reference_line_reference_key do nothing;
  end loop;
end;
$$;

-- Persist the links atomically with the report and supplier price rows.
create or replace function public.hst_save_sale_analysis(p_id uuid,p_payload jsonb) returns uuid
language plpgsql security invoker set search_path=public,pg_temp as $$
declare r jsonb;
begin
 if p_payload->>'id' is distinct from p_id::text or jsonb_typeof(p_payload->'lines') is distinct from 'array'
   or jsonb_array_length(p_payload->'lines') not between 1 and 500 then raise exception 'Invalid analysis'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
 insert into public.sale_cost_analyses(id,invoice,purchase_order,customer,dated,stage,payload,account_sale_id,legacy_sale_id)
 values(p_id,p_payload->>'invoice',p_payload->>'purchase_order',p_payload->>'customer',(p_payload->>'dated')::date,p_payload->>'stage',p_payload,
   nullif(p_payload->>'account_sale_id','')::uuid,nullif(p_payload->>'legacy_sale_id','')::bigint)
 on conflict(id) do update set invoice=excluded.invoice,purchase_order=excluded.purchase_order,customer=excluded.customer,
 dated=excluded.dated,stage=excluded.stage,payload=excluded.payload,account_sale_id=excluded.account_sale_id,legacy_sale_id=excluded.legacy_sale_id,updated_at=now();
 for r in select value from jsonb_array_elements(p_payload->'lines') where coalesce(btrim(value->>'supplier'),'')<>'' and jsonb_typeof(value->'buy')='number' loop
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
 and id not in(select (value->>'id')::uuid from jsonb_array_elements(p_payload->'lines') where coalesce(btrim(value->>'supplier'),'')<>'' and jsonb_typeof(value->'buy')='number');
 return p_id;
end;
$$;

revoke all on function public.hst_account_purchase_batch(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hst_account_purchase_batch(uuid,jsonb) to service_role;
revoke all on function public.hst_save_sale_analysis(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hst_save_sale_analysis(uuid,jsonb) to service_role;
commit;

