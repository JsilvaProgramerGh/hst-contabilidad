-- Simplify collection entry: a toggle may classify the remaining invoice balance
-- as an unclassified withholding, while keeping it separate from actual cash.
alter table public.account_withholdings
  add column if not exists withheld_unclassified numeric(14,2) not null default 0
    check (withheld_unclassified >= 0 and withheld_unclassified <> 'NaN'::numeric),
  add column if not exists source_payment_id uuid references public.account_payments(id) on delete cascade;
alter table public.account_withholdings drop constraint if exists account_withholdings_check1;
alter table public.account_withholdings drop constraint if exists account_withholdings_positive_total;
alter table public.account_withholdings add constraint account_withholdings_positive_total
  check (withheld_vat + withheld_income + withheld_unclassified > 0);
create unique index if not exists account_withholdings_source_payment_unique
  on public.account_withholdings(source_payment_id) where source_payment_id is not null;

create or replace function public.hst_validate_payment_withholdings()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare total numeric; used numeric; prior_paid numeric := 0;
begin
  if new.sale_id is not null then
    select gross into total from public.account_sales where id=new.sale_id for update;
    select coalesce(sum(p.amount),0) into used from public.account_payments p where p.sale_id=new.sale_id;
    used := used + coalesce((select sum(withheld_vat+withheld_income+withheld_unclassified) from public.account_withholdings where sale_id=new.sale_id),0);
  elsif new.legacy_id is not null then
    select monto, case when lower(estado) in ('pagada','pagado') then monto else 0 end into total,prior_paid from public.facturas where id=new.legacy_id for update;
    select coalesce(sum(monto),0) into used from public.pagos_factura where factura_id=new.legacy_id;
    select greatest(used,coalesce(prior_paid,0)) + coalesce(sum(p.amount),0) into used from public.account_payments p where p.legacy_id=new.legacy_id;
    used := used + coalesce((select sum(withheld_vat+withheld_income+withheld_unclassified) from public.account_withholdings where legacy_id=new.legacy_id),0);
  elsif new.purchase_id is not null then
    select gross into total from public.account_purchases where id=new.purchase_id for update;
    select coalesce(sum(p.amount),0) into used from public.account_payments p where p.purchase_id=new.purchase_id;
  end if;
  if total is null or used + new.amount > total then
    raise exception 'El cobro supera el saldo real disponible después de las retenciones.' using errcode='P0001';
  end if;
  return new;
end $$;

create or replace function public.hst_account_collect(p_id uuid,p_data jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  previous jsonb;
  invoice uuid := nullif(p_data->>'sale_id','')::uuid;
  legacy bigint := nullif(p_data->>'legacy_id','')::bigint;
  amount numeric(14,2) := nullif(p_data->>'amount','')::numeric;
  total numeric; used numeric; prior_paid numeric := 0; withheld numeric;
  payment_date date := nullif(p_data->>'paid_on','')::date;
  payment_id uuid := gen_random_uuid();
  retain_remainder boolean := coalesce((p_data->>'retain_remainder')::boolean,false);
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select payload into previous from public.account_requests where id=p_id;
  if found then if previous<>p_data then raise exception 'La solicitud ya se usó con otros datos.' using errcode='P0001'; end if; return; end if;
  if num_nonnulls(invoice,legacy)<>1 or amount is null or amount<=0 or payment_date is null or payment_date>(now() at time zone 'America/Guayaquil')::date then
    raise exception 'Revisa la factura, el monto y la fecha del cobro.' using errcode='P0001';
  end if;
  if invoice is not null then
    select gross into total from public.account_sales where id=invoice for update;
    select coalesce(sum(p.amount),0) into used from public.account_payments p where p.sale_id=invoice;
    used:=used+coalesce((select sum(withheld_vat+withheld_income+withheld_unclassified) from public.account_withholdings where sale_id=invoice),0);
  else
    select monto,case when lower(estado) in ('pagada','pagado') then monto else 0 end into total,prior_paid from public.facturas where id=legacy for update;
    select coalesce(sum(monto),0) into used from public.pagos_factura where factura_id=legacy;
    select greatest(used,coalesce(prior_paid,0))+coalesce(sum(p.amount),0) into used from public.account_payments p where p.legacy_id=legacy;
    used:=used+coalesce((select sum(withheld_vat+withheld_income+withheld_unclassified) from public.account_withholdings where legacy_id=legacy),0);
  end if;
  if total is null or used+amount>total then raise exception 'El cobro supera el saldo pendiente.' using errcode='P0001'; end if;
  withheld:=case when retain_remainder then round(total-used-amount,2) else 0 end;
  insert into public.account_payments(id,sale_id,legacy_id,purchase_id,amount,paid_on,note)
    values(payment_id,invoice,legacy,null,amount,payment_date,nullif(btrim(p_data->>'note'),''));
  if withheld>0 then
    insert into public.account_withholdings(id,sale_id,legacy_id,withheld_vat,withheld_income,withheld_unclassified,withheld_on,reference,note,source_payment_id)
      values(gen_random_uuid(),invoice,legacy,0,0,withheld,payment_date,null,'Diferencia asumida como retención, pendiente de clasificar',payment_id);
  end if;
  insert into public.account_requests values(p_id,p_data);
end $$;

create or replace function public.hst_account_manage(p_id uuid,p_data jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  previous jsonb; act text:=p_data->>'action'; target_payment public.account_payments%rowtype;
  target_id uuid:=nullif(p_data->>'payment_id','')::uuid; sale_id uuid:=nullif(p_data->>'sale_id','')::uuid;
  amount numeric(14,2):=nullif(p_data->>'amount','')::numeric; paid_date date:=nullif(p_data->>'paid_on','')::date;
  total numeric; used numeric; prior_paid numeric:=0; source_withholding uuid; new_remainder numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select payload into previous from public.account_requests where id=p_id;
  if found then if previous<>p_data then raise exception 'La solicitud ya se usó con otros datos.' using errcode='P0001'; end if; return; end if;
  if act in ('payment_update','payment_delete') then
    select * into target_payment from public.account_payments where id=target_id for update;
    if not found then raise exception 'No se encontró el cobro.' using errcode='P0001'; end if;
    if act='payment_delete' then
      delete from public.account_payments where id=target_id;
    else
      if amount is null or amount<=0 or paid_date is null or paid_date>(now() at time zone 'America/Guayaquil')::date then raise exception 'Revisa el monto y la fecha del cobro.' using errcode='P0001'; end if;
      if target_payment.sale_id is not null then
        select gross into total from public.account_sales where id=target_payment.sale_id for update;
        select coalesce(sum(p.amount),0) into used from public.account_payments p where p.sale_id=target_payment.sale_id and p.id<>target_id;
        used:=used+coalesce((select sum(withheld_vat+withheld_income+withheld_unclassified) from public.account_withholdings where sale_id=target_payment.sale_id and source_payment_id is distinct from target_id),0);
      elsif target_payment.legacy_id is not null then
        select monto,case when lower(estado) in ('pagada','pagado') then monto else 0 end into total,prior_paid from public.facturas where id=target_payment.legacy_id for update;
        select coalesce(sum(monto),0) into used from public.pagos_factura where factura_id=target_payment.legacy_id;
        select greatest(used,coalesce(prior_paid,0))+coalesce(sum(p.amount),0) into used from public.account_payments p where p.legacy_id=target_payment.legacy_id and p.id<>target_id;
        used:=used+coalesce((select sum(withheld_vat+withheld_income+withheld_unclassified) from public.account_withholdings where legacy_id=target_payment.legacy_id and source_payment_id is distinct from target_id),0);
      else
        select gross into total from public.account_purchases where id=target_payment.purchase_id for update;
        select coalesce(sum(p.amount),0) into used from public.account_payments p where p.purchase_id=target_payment.purchase_id and p.id<>target_id;
      end if;
      if total is null or used+amount>total then raise exception 'El monto supera el saldo disponible.' using errcode='P0001'; end if;
      update public.account_payments set amount=(p_data->>'amount')::numeric,paid_on=paid_date,note=nullif(btrim(p_data->>'note'),'') where id=target_id;
      select id into source_withholding from public.account_withholdings where source_payment_id=target_id for update;
      if source_withholding is not null then
        new_remainder:=round(total-used-amount,2);
        if new_remainder<=0 then delete from public.account_withholdings where id=source_withholding;
        else update public.account_withholdings set withheld_unclassified=new_remainder,withheld_on=paid_date where id=source_withholding;
        end if;
      end if;
    end if;
  elsif act='sale_delete' then
    sale_id:=coalesce(sale_id,nullif(p_data->>'id','')::uuid);
    perform 1 from public.account_sales where id=sale_id for update;
    if not found then raise exception 'No se encontró la factura.' using errcode='P0001'; end if;
    if exists(select 1 from public.account_allocations where account_allocations.sale_id=sale_id) or
       exists(select 1 from public.sale_cost_analyses where account_sale_id=sale_id) then
      raise exception 'Esta factura tiene costos o un informe de rentabilidad asociado; desvincúlalo antes de eliminarla.' using errcode='P0001';
    end if;
    delete from public.account_withholdings where sale_id=sale_id;
    delete from public.account_payments where account_payments.sale_id=sale_id;
    delete from public.account_sale_lines where account_sale_lines.sale_id=sale_id;
    delete from public.account_sales where id=sale_id;
  else raise exception 'Operación inválida.' using errcode='P0001';
  end if;
  insert into public.account_requests values(p_id,p_data);
end $$;

revoke all on function public.hst_account_collect(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hst_account_collect(uuid,jsonb) to service_role;
revoke all on function public.hst_account_manage(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hst_account_manage(uuid,jsonb) to service_role;

