-- Add one manual, per-product purchase cost directly to a sale.
-- It is also recorded in supplier price history and may be marked paid.
create or replace function public.hst_account_manual_cost(p_id uuid,p_data jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  previous jsonb;
  invoice uuid := nullif(p_data->>'sale_id','')::uuid;
  line_no integer := nullif(p_data->>'line','')::integer;
  quantity numeric(14,4) := nullif(p_data->>'qty','')::numeric;
  unit_cost numeric(14,2) := nullif(p_data->>'unit_cost','')::numeric;
  has_vat boolean := coalesce((p_data->>'has_vat')::boolean,false);
  vat_unit numeric(14,2) := case when coalesce((p_data->>'has_vat')::boolean,false) then coalesce(nullif(p_data->>'vat_per_unit','')::numeric,0) else 0 end;
  eligible_percent numeric(7,4) := coalesce(nullif(p_data->>'eligible','')::numeric,0);
  purchase_date date := nullif(p_data->>'issued','')::date;
  supplier_name text := nullif(btrim(p_data->>'supplier'),'');
  paid boolean := coalesce((p_data->>'purchase_paid')::boolean,false);
  sale_date date;
  sale_qty numeric(14,4);
  allocated numeric(14,4);
  purchase_gross numeric(14,2);
  purchase_vat numeric(14,2);
  payment_id uuid := gen_random_uuid();
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select payload into previous from public.account_requests where id=p_id;
  if found then
    if previous<>p_data then raise exception 'La solicitud ya se usó con otros datos.' using errcode='P0001'; end if;
    return;
  end if;
  if invoice is null or line_no is null or quantity is null or quantity<=0 or unit_cost is null or unit_cost<=0 or
     purchase_date is null or purchase_date>(now() at time zone 'America/Guayaquil')::date or supplier_name is null or
     vat_unit<0 or eligible_percent not in (0,100) or (not has_vat and eligible_percent<>0) then
    raise exception 'Revisa proveedor, producto, fecha, cantidad, costo e IVA.' using errcode='P0001';
  end if;
  select issued into sale_date from public.account_sales where id=invoice for update;
  select qty into sale_qty from public.account_sale_lines where sale_id=invoice and line=line_no for update;
  if sale_date is null or sale_qty is null or purchase_date>sale_date then
    raise exception 'No se encontró el producto de la venta o la compra es posterior a la venta.' using errcode='P0001';
  end if;
  select coalesce(sum(a.qty),0) into allocated from public.account_allocations a where a.sale_id=invoice and a.line=line_no;
  if quantity+allocated>sale_qty then raise exception 'La cantidad asignada supera la cantidad vendida.' using errcode='P0001'; end if;

  purchase_vat:=round(quantity*vat_unit,2);
  purchase_gross:=round(quantity*(unit_cost+vat_unit),2);
  insert into public.account_purchases(id,kind,supplier,reference,line_reference,description,issued,qty,gross,vat,eligible)
    select p_id,'producto',supplier_name,'MANUAL-'||left(p_id::text,8),line_no::text,l.product,purchase_date,quantity,purchase_gross,
      purchase_vat,case when purchase_vat=0 then 0 else eligible_percent end
    from public.account_sale_lines l where l.sale_id=invoice and l.line=line_no;
  insert into public.account_allocations(sale_id,line,purchase_id,qty) values(invoice,line_no,p_id,quantity);
  if paid then
    insert into public.account_payments(id,sale_id,legacy_id,purchase_id,amount,paid_on,note)
      values(payment_id,null,null,p_id,purchase_gross,purchase_date,'Compra manual pagada');
  end if;
  insert into public.account_requests(id,payload) values(p_id,p_data);
end $$;

revoke all on function public.hst_account_manual_cost(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hst_account_manual_cost(uuid,jsonb) to service_role;

