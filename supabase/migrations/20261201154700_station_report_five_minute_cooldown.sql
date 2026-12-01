begin;

alter table public.reports
  add column if not exists client_request_id uuid;

create unique index if not exists reports_reporter_client_request_uidx
  on public.reports (reporter_key, client_request_id)
  where client_request_id is not null;

-- Shorten existing cooldown markers without changing their report records.
update public.station_report_icon_submissions submission
set next_allowed_at = report.created_at + interval '5 minutes'
from public.reports report
where report.id = submission.report_id
  and submission.next_allowed_at > report.created_at + interval '5 minutes';

create or replace function public.get_station_report_submission(p_guest_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  identity_key text;
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in anonymously before loading report selections.';
  end if;
  identity_key := public.station_reporter_key(null);

  select coalesce(jsonb_agg(jsonb_build_object(
    'report', to_jsonb(update_row),
    'station_id', report.station_id,
    'next_allowed_at', submission.next_allowed_at,
    'undone', submission.undone
  ) order by submission.next_allowed_at), '[]'::jsonb)
  into result
  from public.station_report_icon_submissions submission
  join public.reports report on report.id = submission.report_id
  join public.station_updates update_row on update_row.id = submission.report_id
  where submission.reporter_key = identity_key
    and submission.location_key = 'station:' || report.station_id
    and submission.next_allowed_at > clock_timestamp();

  return result;
end;
$$;

create or replace function public.submit_station_report(p_guest_token uuid, p_report jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  identity_key text;
  station_row public.stations;
  submission public.station_report_icon_submissions;
  saved public.station_updates;
  canonical public.reports;
  existing_request public.reports;
  station_name text := nullif(btrim(p_report->>'station_name'), '');
  station_id text := nullif(btrim(p_report->>'station_id'), '');
  category_name text := nullif(btrim(p_report->>'category'), '');
  scope_name text := coalesce(nullif(btrim(p_report->>'scope'), ''), 'station_wide');
  requested_line text := nullif(btrim(p_report->>'line_name'), '');
  request_id uuid;
  request_id_text text := nullif(btrim(p_report->>'client_request_id'), '');
  requested_line_ids text[] := coalesce(
    array(select jsonb_array_elements_text(p_report->'affected_line_ids')),
    array[]::text[]
  );
  expires_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in anonymously before submitting a report.';
  end if;
  identity_key := public.station_reporter_key(null);

  if request_id_text is not null then
    begin
      request_id := request_id_text::uuid;
    exception when invalid_text_representation then
      raise exception 'The report request ID is invalid.';
    end;
  end if;

  if station_name is null then raise exception 'Choose a canonical station.'; end if;
  select * into station_row from public.stations
    where normalized_name = lower(regexp_replace(station_name, '[^a-zA-Z0-9]+', '', 'g'));
  if not found then raise exception 'Choose a station from the search results.'; end if;
  if station_id is not null and station_id <> station_row.id then
    raise exception 'The selected station does not match its canonical ID.';
  end if;
  if category_name is null then raise exception 'Select an issue to report.'; end if;
  if scope_name not in ('station_wide', 'line_specific') then raise exception 'Choose a valid report scope.'; end if;
  if requested_line is not null and cardinality(requested_line_ids) = 0 then
    requested_line_ids := array[requested_line];
  end if;
  if scope_name = 'line_specific' and cardinality(requested_line_ids) = 0 then
    raise exception 'Choose at least one affected line.';
  end if;
  if scope_name = 'station_wide' then requested_line_ids := array[]::text[]; end if;
  if requested_line is not null then
    if not exists (
      select 1 from public.lines l
      join public.station_lines sl on sl.line_id = l.id and sl.station_id = station_row.id
      where l.normalized_name = lower(regexp_replace(requested_line, '[^a-zA-Z0-9]+', '', 'g'))
        and (sl.valid_to is null or sl.valid_to >= current_date)
    ) then raise exception 'That line is not mapped to this station.'; end if;
  end if;
  if scope_name = 'line_specific' and exists (
    select 1 from unnest(requested_line_ids) selected
    where not exists (
      select 1 from public.lines l
      join public.station_lines sl on sl.line_id = l.id and sl.station_id = station_row.id
      where (l.id = selected or l.normalized_name = lower(regexp_replace(selected, '[^a-zA-Z0-9]+', '', 'g')))
        and (sl.valid_to is null or sl.valid_to >= current_date)
    )
  ) then raise exception 'One or more selected lines are not mapped to this station.'; end if;

  if request_id is not null then
    perform pg_advisory_xact_lock(pg_catalog.hashtext(identity_key || ':request:' || request_id::text));
    select * into existing_request from public.reports
      where reporter_key = identity_key and client_request_id = request_id
      for update;
    if found then
      if existing_request.station_id <> station_row.id or existing_request.category <> category_name then
        raise exception 'A report request ID cannot be reused for a different station or category.';
      end if;
      select * into submission from public.station_report_icon_submissions
        where reporter_key = identity_key and location_key = 'station:' || station_row.id
          and category = category_name for update;
      if found then
        select * into saved from public.station_updates where id = submission.report_id;
        if found then
          return jsonb_build_object(
            'report', to_jsonb(saved),
            'station_id', station_row.id,
            'next_allowed_at', submission.next_allowed_at,
            'undone', submission.undone,
            'idempotent_replay', true
          );
        end if;
      end if;
      select * into saved from public.station_updates where id = existing_request.id;
      if not found then
        raise exception 'The original report is no longer available.';
      end if;
      return jsonb_build_object(
        'report', to_jsonb(saved),
        'station_id', station_row.id,
        'next_allowed_at', existing_request.created_at + interval '5 minutes',
        'undone', false,
        'idempotent_replay', true
      );
    end if;
  end if;

  insert into public.station_report_icon_submissions (reporter_key, location_key, category)
  values (identity_key, 'station:' || station_row.id, category_name)
  on conflict do nothing;
  select * into submission from public.station_report_icon_submissions
    where reporter_key = identity_key and location_key = 'station:' || station_row.id
      and category = category_name for update;
  if submission.next_allowed_at > clock_timestamp() then
    select * into saved from public.station_updates where id = submission.report_id for update;
    if not found or saved.status = 'EXPIRED' then
      raise exception 'This report has expired. Please try again later.';
    end if;
    if submission.undone then
      update public.station_updates
      set status = case when confirms >= 3 then 'CONFIRMED' else 'ACTIVE' end, updated_at = now()
      where id = submission.report_id returning * into saved;
      update public.station_report_icon_submissions set undone = false
      where reporter_key = identity_key and location_key = 'station:' || station_row.id and category = category_name;
    end if;
    return jsonb_build_object(
      'report', to_jsonb(saved),
      'station_id', station_row.id,
      'next_allowed_at', submission.next_allowed_at,
      'undone', false
    );
  end if;

  insert into public.reports (
    station_id, reporter_key, category, label, tone, message, where_on,
    author_id, user_id, scope, expires_at, client_request_id
  )
  values (
    station_row.id, identity_key, category_name, p_report->>'label', p_report->>'tone',
    p_report->>'message', p_report->>'where_on', auth.uid(), auth.uid(),
    scope_name, now() + interval '24 hours', request_id
  )
  returning * into canonical;
  if scope_name = 'station_wide' then
    insert into public.report_lines (report_id, line_id)
    select canonical.id, sl.line_id from public.station_lines sl
    where sl.station_id = station_row.id and (sl.valid_to is null or sl.valid_to >= current_date);
  else
    insert into public.report_lines (report_id, line_id)
    select canonical.id, l.id
    from unnest(requested_line_ids) selected
    join public.lines l on l.id = selected
      or l.normalized_name = lower(regexp_replace(selected, '[^a-zA-Z0-9]+', '', 'g'));
  end if;
  insert into public.station_updates (id, station_name, kind, category, label, tone, message, where_on, author_id, author_initial)
  values (canonical.id, station_row.name, 'report', category_name, p_report->>'label', p_report->>'tone',
    p_report->>'message', p_report->>'where_on', auth.uid(),
    coalesce(nullif(upper(left(auth.jwt()->>'email', 1)), ''), 'A'))
  returning * into saved;

  expires_at := clock_timestamp() + interval '5 minutes';
  update public.station_report_icon_submissions
  set report_id = saved.id, next_allowed_at = expires_at, undone = false
  where reporter_key = identity_key and location_key = 'station:' || station_row.id
    and category = category_name
  returning * into submission;
  return jsonb_build_object(
    'report', to_jsonb(saved),
    'station_id', station_row.id,
    'next_allowed_at', submission.next_allowed_at,
    'undone', false
  );
end;
$$;

create or replace function public.undo_station_report(p_guest_token uuid, p_report_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  identity_key text;
  submission public.station_report_icon_submissions;
  saved public.station_updates;
  station_id text;
begin
  if auth.uid() is null then
    raise exception 'Sign in anonymously before updating a report.';
  end if;
  identity_key := public.station_reporter_key(null);
  select * into submission from public.station_report_icon_submissions
    where reporter_key = identity_key and report_id = p_report_id for update;
  if not found then raise exception 'No report to deselect.'; end if;
  if submission.next_allowed_at <= clock_timestamp() then
    raise exception 'The 5-minute selection window has ended.';
  end if;
  select report.station_id into station_id
  from public.reports report where report.id = submission.report_id;
  if not submission.undone then
    update public.station_updates set status = 'RESOLVED', updated_at = now()
      where id = submission.report_id and status in ('ACTIVE', 'CONFIRMED');
    update public.station_report_icon_submissions set undone = true
      where reporter_key = identity_key and location_key = submission.location_key and category = submission.category;
  end if;
  select * into saved from public.station_updates where id = submission.report_id;
  return jsonb_build_object(
    'report', to_jsonb(saved),
    'station_id', station_id,
    'next_allowed_at', submission.next_allowed_at,
    'undone', true
  );
end;
$$;

revoke all on function public.get_station_report_submission(uuid) from public, anon, authenticated;
revoke all on function public.submit_station_report(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.undo_station_report(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_station_report_submission(uuid) to authenticated;
grant execute on function public.submit_station_report(uuid, jsonb) to authenticated;
grant execute on function public.undo_station_report(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
