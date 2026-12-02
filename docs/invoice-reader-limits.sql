begin;
create table public.invoice_read_limits(key text primary key, used integer not null check(used>0), expires timestamptz not null);
alter table public.invoice_read_limits enable row level security;
revoke all on public.invoice_read_limits from public,anon,authenticated;
grant select,insert,update,delete on public.invoice_read_limits to service_role;
create function public.hst_claim_invoice_read(p_client text) returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare global_key text;client_key text;
begin
 if p_client !~ '^[a-f0-9]{64}$' then return false;end if;
 global_key:='day:'||to_char(now() at time zone 'UTC','YYYY-MM-DD');
 client_key:='hour:'||to_char(now() at time zone 'UTC','YYYY-MM-DD-HH')||':'||p_client;
 perform pg_advisory_xact_lock(hashtextextended('hst_invoice_read_limits',0));
 delete from public.invoice_read_limits where expires<now();
 if coalesce((select used from public.invoice_read_limits where key=global_key),0)>=20
 or coalesce((select used from public.invoice_read_limits where key=client_key),0)>=5 then return false;end if;
 insert into public.invoice_read_limits(key,used,expires) values(global_key,1,now()+interval '25 hours'),(client_key,1,now()+interval '2 hours')
 on conflict(key) do update set used=invoice_read_limits.used+1;
 return true;
end;$$;
revoke all on function public.hst_claim_invoice_read(text) from public,anon,authenticated;
grant execute on function public.hst_claim_invoice_read(text) to service_role;
commit;
