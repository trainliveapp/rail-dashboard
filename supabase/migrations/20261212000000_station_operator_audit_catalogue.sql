begin;

create table if not exists public.operators (
  id text primary key,
  source_code text unique,
  display_name text not null,
  active boolean not null default true,
  source_updated_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.station_operators (
  station_id text not null references public.stations(id) on delete cascade,
  operator_id text not null references public.operators(id) on delete cascade,
  source text not null default 'National Rail',
  source_updated_at timestamptz,
  primary key (station_id, operator_id)
);

create index if not exists station_operators_operator_idx
  on public.station_operators (operator_id, station_id);

create or replace function public.search_stations(
  p_query text default '',
  p_limit integer default 10000,
  p_offset integer default 0
)
returns table (
  id text, name text, code text, latitude double precision, longitude double precision,
  locality text, parent_locality text, mode text, modes text[],
  network_names text[], aliases text[], is_active boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  with query_value as (
    select lower(regexp_replace(trim(coalesce(p_query, '')), '[^a-zA-Z0-9]+', '', 'g')) as value
  )
  select s.id, s.name, s.code, s.latitude, s.longitude, s.locality, s.parent_locality,
    s.mode, s.modes, s.network_names, s.aliases, s.is_active
  from public.stations s cross join query_value q
  where s.is_active and (
    q.value = ''
    or s.normalized_name like '%' || q.value || '%'
    or lower(coalesce(s.code, '')) like '%' || q.value || '%'
    or exists (
      select 1 from unnest(s.aliases) alias
      where lower(regexp_replace(alias, '[^a-zA-Z0-9]+', '', 'g')) like '%' || q.value || '%'
    )
    or lower(regexp_replace(coalesce(s.locality, ''), '[^a-zA-Z0-9]+', '', 'g')) like '%' || q.value || '%'
  )
  order by
    case when s.normalized_name = q.value then 0
         when lower(coalesce(s.code, '')) = q.value then 1
         when s.normalized_name like q.value || '%' then 2 else 3 end,
    s.name, s.locality nulls last, s.id
  limit least(greatest(coalesce(p_limit, 10000), 1), 10000)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.search_stations(text, integer, integer) from public;
grant execute on function public.search_stations(text, integer, integer) to anon, authenticated;

create or replace function public.get_station_operator_audit()
returns table (
  operator_id text,
  source_code text,
  operator_name text,
  expected_count bigint,
  searchable_count bigint,
  map_enabled_count bigint,
  missing_crs text[]
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    o.id,
    o.source_code,
    o.display_name,
    count(distinct so.station_id) as expected_count,
    count(distinct case when s.is_active then s.id end) as searchable_count,
    count(distinct case
      when s.is_active and s.latitude is not null and s.longitude is not null then s.id
    end) as map_enabled_count,
    coalesce(array_agg(distinct s.code) filter (
      where s.id is null or not s.is_active or s.latitude is null or s.longitude is null
    ), array[]::text[])
  from public.operators o
  left join public.station_operators so on so.operator_id = o.id
  left join public.stations s on s.id = so.station_id
  group by o.id, o.source_code, o.display_name
  order by o.display_name;
$$;

revoke all on function public.get_station_operator_audit() from public;
grant execute on function public.get_station_operator_audit() to anon, authenticated;

commit;
