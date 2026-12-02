begin;
create table public.product_price_history (
  id uuid primary key,
  product text not null check(length(product) between 1 and 400),
  details text not null default '', group_key text not null check(length(group_key) between 1 and 1000),
  supplier text not null check(length(supplier) between 1 and 400), reference text not null default '',
  dated date not null, unit text not null, pack numeric not null check(pack>0), qty numeric not null check(qty>0),
  buy numeric check(buy>=0), sell numeric check(sell>=0),
  buy_vat numeric check(buy_vat between 0 and 100), sell_vat numeric check(sell_vat between 0 and 100),
  credit numeric check(credit between 0 and 100), extra numeric not null default 0 check(extra>=0),
  availability text not null check(availability in ('disponible','no disponible','desconocida')),
  status text not null check(status in ('oferta','compra','venta')),
  created_at timestamptz not null default now()
);
create index product_price_history_group_date on public.product_price_history(group_key, dated desc);
alter table public.product_price_history enable row level security;
revoke all on public.product_price_history from public, anon, authenticated;
grant select, insert, update on public.product_price_history to service_role;
commit;
