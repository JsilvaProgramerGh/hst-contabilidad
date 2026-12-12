-- Separate tax withholdings from money actually collected.
-- Additive migration: preserves existing invoices and payment records.
create table if not exists public.account_withholdings (
  id uuid primary key,
  sale_id uuid references public.account_sales(id),
  legacy_id bigint references public.facturas(id),
  withheld_vat numeric(14,2) not null default 0 check (withheld_vat >= 0 and withheld_vat <> 'NaN'::numeric),
  withheld_income numeric(14,2) not null default 0 check (withheld_income >= 0 and withheld_income <> 'NaN'::numeric),
  withheld_on date not null,
  reference text,
  note text,
  check (num_nonnulls(sale_id, legacy_id) = 1),
  check (withheld_vat + withheld_income > 0)
);
create index if not exists account_withholdings_sale_idx on public.account_withholdings(sale_id);
create index if not exists account_withholdings_legacy_idx on public.account_withholdings(legacy_id);
alter table public.account_withholdings enable row level security;
revoke all on public.account_withholdings from public, anon, authenticated;
grant select, insert, update on public.account_withholdings to service_role;

-- Keep cash payments within the invoice balance after previously recorded withholdings.
create or replace function public.hst_validate_payment_withholdings()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  total numeric;
  used numeric;
  prior_paid numeric := 0;
begin
  if new.sale_id is not null then
    select gross into total from public.account_sales where id=new.sale_id for update;
    select coalesce(sum(amount),0) into used from public.account_payments where sale_id=new.sale_id;
    used := used + coalesce((select sum(withheld_vat+withheld_income) from public.account_withholdings where sale_id=new.sale_id),0);
  elsif new.legacy_id is not null then
    select monto, case when lower(estado) in ('pagada','pagado') then monto else 0 end
      into total,prior_paid from public.facturas where id=new.legacy_id for update;
    select coalesce(sum(monto),0) into used from public.pagos_factura where factura_id=new.legacy_id;
    select greatest(used,coalesce(prior_paid,0)) + coalesce(sum(amount),0) into used
      from public.account_payments where legacy_id=new.legacy_id;
    used := used + coalesce((select sum(withheld_vat+withheld_income) from public.account_withholdings where legacy_id=new.legacy_id),0);
  elsif new.purchase_id is not null then
    select gross into total from public.account_purchases where id=new.purchase_id for update;
    select coalesce(sum(amount),0) into used from public.account_payments where purchase_id=new.purchase_id;
  end if;
  if total is null or used + new.amount > total then
    raise exception 'El cobro supera el saldo real disponible después de las retenciones.' using errcode='P0001';
  end if;
  return new;
end $$;

drop trigger if exists account_payments_respect_withholdings on public.account_payments;
create trigger account_payments_respect_withholdings
before insert on public.account_payments
for each row execute function public.hst_validate_payment_withholdings();

create or replace function public.hst_account_withholding_write(p_id uuid, p_data jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  previous jsonb;
  invoice uuid := nullif(p_data->>'sale_id','')::uuid;
  legacy bigint := nullif(p_data->>'legacy_id','')::bigint;
  amount_vat numeric(14,2) := coalesce(nullif(p_data->>'withheld_vat','')::numeric,0);
  amount_income numeric(14,2) := coalesce(nullif(p_data->>'withheld_income','')::numeric,0);
  total numeric;
  used numeric;
  prior_paid numeric := 0;
  withholding_date date := nullif(p_data->>'withheld_on','')::date;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0));
  select payload into previous from public.account_requests where id=p_id;
  if found then
    if previous <> p_data then raise exception 'La solicitud ya se usó con otros datos.' using errcode='P0001'; end if;
    return;
  end if;
  if num_nonnulls(invoice,legacy) <> 1 or amount_vat < 0 or amount_income < 0 or
     amount_vat + amount_income <= 0 or withholding_date is null or
     coalesce(length(btrim(p_data->>'reference')),0) not between 1 and 64 or
     withholding_date > (now() at time zone 'America/Guayaquil')::date then
    raise exception 'Indica una factura, un valor retenido positivo y una fecha válida.' using errcode='P0001';
  end if;
  if invoice is not null then
    select gross into total from public.account_sales where id=invoice for update;
    select coalesce(sum(pay.amount),0) into used from public.account_payments pay where sale_id=invoice;
    used := used + coalesce((select sum(w.withheld_vat+w.withheld_income) from public.account_withholdings w where sale_id=invoice),0);
  else
    select monto, case when lower(estado) in ('pagada','pagado') then monto else 0 end
      into total, prior_paid from public.facturas where id=legacy for update;
    select coalesce(sum(monto),0) into used from public.pagos_factura where factura_id=legacy;
    select greatest(used,coalesce(prior_paid,0)) + coalesce(sum(pay.amount),0) into used
      from public.account_payments pay where legacy_id=legacy;
    used := used + coalesce((select sum(w.withheld_vat+w.withheld_income) from public.account_withholdings w where legacy_id=legacy),0);
  end if;
  if total is null or used + amount_vat + amount_income > total then
    raise exception 'La retención supera el saldo de la factura o la factura no existe.' using errcode='P0001';
  end if;
  insert into public.account_withholdings(id,sale_id,legacy_id,withheld_vat,withheld_income,withheld_on,reference,note)
    values(p_id,invoice,legacy,amount_vat,amount_income,withholding_date,nullif(btrim(p_data->>'reference'),''),nullif(btrim(p_data->>'note'),''));
  insert into public.account_requests values(p_id,p_data);
end $$;

revoke all on function public.hst_account_withholding_write(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.hst_account_withholding_write(uuid,jsonb) to service_role;
revoke all on function public.hst_validate_payment_withholdings() from public, anon, authenticated;
grant execute on function public.hst_validate_payment_withholdings() to service_role;

