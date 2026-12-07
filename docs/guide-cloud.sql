begin;
create table public.delivery_guide_records(kind text not null check(kind in ('guide','vehicle','destination','sender')),key text not null,payload jsonb not null,number bigint unique,updated_at timestamptz not null default now(),primary key(kind,key));
create table public.delivery_guide_counter(id boolean primary key default true check(id),value bigint not null default 0);
insert into public.delivery_guide_counter(id,value) values(true,0);
alter table public.delivery_guide_records enable row level security;
alter table public.delivery_guide_counter enable row level security;
revoke all on public.delivery_guide_records,public.delivery_guide_counter from public,anon,authenticated;
grant select,insert,update on public.delivery_guide_records,public.delivery_guide_counter to service_role;
create function public.hst_save_guide_entries(p_entries jsonb,p_legacy boolean default false,p_floor bigint default 0) returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare e jsonb; content jsonb; seq bigint; existing bigint; requested bigint; assigned bigint; answer jsonb='[]'::jsonb;
begin
 if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries)>2000 or p_floor<0 or p_floor>999999999 then raise exception 'Invalid entries'; end if;
 select value into seq from public.delivery_guide_counter where id=true for update;
 if p_legacy then seq=greatest(seq,p_floor); end if;
 -- One shared row lock protects numbering across every device and all entries in the batch.
 for e in select value from jsonb_array_elements(p_entries) loop
  if e->>'kind' not in ('guide','vehicle','destination','sender') or coalesce(e->>'key','')='' or jsonb_typeof(e->'payload') is distinct from 'object' then raise exception 'Invalid record'; end if;
  content=e->'payload'; assigned=null;
  if e->>'kind'='guide' then
   select number into existing from public.delivery_guide_records where kind='guide' and key=e->>'key';
   if found then assigned=existing;
   else
    requested=case when p_legacy and content->>'number' ~ '^GE-[0-9]{1,9}$' then substring(content->>'number' from 4)::bigint else null end;
    if requested>0 and not exists(select 1 from public.delivery_guide_records where number=requested) then assigned=requested;seq=greatest(seq,assigned);
    else seq=seq+1;assigned=seq;if p_legacy and requested>0 then content=jsonb_set(content,'{previousNumber}',to_jsonb(content->>'number'));end if;end if;
   end if;
   content=jsonb_set(content,'{number}',to_jsonb('GE-'||lpad(assigned::text,greatest(6,length(assigned::text)),'0')));
  end if;
  if p_legacy then
   insert into public.delivery_guide_records(kind,key,payload,number) values(e->>'kind',e->>'key',content,assigned) on conflict(kind,key) do nothing;
  else
   insert into public.delivery_guide_records(kind,key,payload,number) values(e->>'kind',e->>'key',content,assigned) on conflict(kind,key) do update set payload=excluded.payload,updated_at=now();
  end if;
  answer=answer||jsonb_build_array(jsonb_build_object('kind',e->>'kind','key',e->>'key','payload',content));
 end loop;
 update public.delivery_guide_counter set value=seq where id=true;
 return jsonb_build_object('entries',answer,'sequence',seq);
end;$$;
revoke all on function public.hst_save_guide_entries(jsonb,boolean,bigint) from public,anon,authenticated;
grant execute on function public.hst_save_guide_entries(jsonb,boolean,bigint) to service_role;
commit;

