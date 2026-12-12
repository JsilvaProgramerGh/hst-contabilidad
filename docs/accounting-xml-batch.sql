begin;

alter table public.account_sales add column if not exists customer_ruc text;
alter table public.account_purchases add column if not exists supplier_ruc text;

-- Atomically records every detail line from one supplier invoice. The XML itself
-- never implies that the invoice was paid or that its VAT is credit-eligible.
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

revoke all on function public.hst_account_purchase_batch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.hst_account_purchase_batch(uuid, jsonb) to service_role;

commit;


