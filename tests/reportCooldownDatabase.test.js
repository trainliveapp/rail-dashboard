import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import test from 'node:test'

test('database limits report submissions and permits only the reporter to undo without resetting cooldown', {
  skip: !process.env.REVIEW_TEST_PGLITE_MODULE,
}, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.REVIEW_TEST_PGLITE_MODULE).href)
  const db = new PGlite()
  const token = '00000000-0000-0000-0000-000000000001'
  const other = '00000000-0000-0000-0000-000000000002'
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create publication supabase_realtime;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20240819000000_station_reporting_schema.sql', import.meta.url), 'utf8'))
    await db.exec('grant usage on schema public, auth to anon, authenticated; grant select, insert, update, delete on public.station_updates to anon, authenticated;')
    await db.exec(await readFile(new URL('../supabase/migrations/20261031000000_station_report_cooldown.sql', import.meta.url), 'utf8'))
    const submit = (guest = token) => db.query('select public.submit_station_report($1, $2::jsonb) as state', [guest, JSON.stringify({ station_name: 'Victoria', category: 'delays', message: 'Delays' })])
    const undo = (guest = token) => db.query('select public.undo_station_report($1) as state', [guest])
    await db.exec('set role anon')
    const state = (await submit()).rows[0].state
    await assert.rejects(submit(), /30 minutes/)
    await assert.rejects(undo(other), /No report/)
    await assert.rejects(db.exec("insert into public.station_updates(kind) values ('report')"), /row-level security/)
    await assert.rejects(db.exec("update public.station_updates set status = 'RESOLVED'"), /permission denied/)
    const undone = (await undo()).rows[0].state
    assert.equal(undone.report.status, 'RESOLVED')
    assert.equal(undone.undone, true)
    assert.equal(undone.next_allowed_at, state.next_allowed_at)
    assert.equal((await undo()).rows[0].state.next_allowed_at, state.next_allowed_at)
    await assert.rejects(submit(), /30 minutes/)
    await submit(other)
    await db.exec("reset role; update public.station_report_submissions set next_allowed_at = now() - interval '1 second'; set role anon;")
    await assert.rejects(undo(), /window has ended/)
    assert.notEqual((await submit()).rows[0].state.report.id, state.report.id)

    // Account limits follow the account even with a different guest token.
    await db.exec(`reset role; insert into auth.users values ('${token}'); set role authenticated;`)
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [token])
    await submit()
    await assert.rejects(submit(other), /30 minutes/)
    assert.equal((await undo(other)).rows[0].state.report.status, 'RESOLVED')
  } finally { await db.close() }
})

test('legacy per-icon migration keeps its historical 30-minute behavior', {
  skip: !process.env.REVIEW_TEST_PGLITE_MODULE,
}, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.REVIEW_TEST_PGLITE_MODULE).href)
  const db = new PGlite()
  const token = '00000000-0000-0000-0000-000000000001'
  const other = '00000000-0000-0000-0000-000000000002'
  const submit = async (category = 'delays', station = 'Victoria', guest = token) => (await db.query(
    'select public.submit_station_report($1, $2::jsonb) as state',
    [guest, JSON.stringify({ station_name: station, category, message: category })],
  )).rows[0].state
  const undo = async (id, guest = token) => (await db.query('select public.undo_station_report($1, $2) as state', [guest, id])).rows[0].state
  const states = async () => (await db.query('select public.get_station_report_submission($1) as state', [token])).rows[0].state
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create publication supabase_realtime;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20240819000000_station_reporting_schema.sql', import.meta.url), 'utf8'))
    await db.exec('grant usage on schema public, auth to anon, authenticated; grant select, insert, update, delete on public.station_updates to anon, authenticated;')
    await db.exec(await readFile(new URL('../supabase/migrations/20261031000000_station_report_cooldown.sql', import.meta.url), 'utf8'))
    const original = await submit()
    await db.exec(await readFile(new URL('../supabase/migrations/20261031000001_report_cooldown_per_icon.sql', import.meta.url), 'utf8'))
    await db.exec('set role anon')
    assert.equal((await states())[0].report.id, original.report.id)
    assert.equal((await states())[0].next_allowed_at, original.next_allowed_at)

    // Even concurrent/duplicate requests cannot create extra votes.
    const repeated = await Promise.all(Array.from({ length: 100 }, () => submit()))
    assert.ok(repeated.every((state) => state.report.id === original.report.id))
    assert.equal((await db.query('select count(*)::int as n from public.station_updates')).rows[0].n, 1)
    await assert.rejects(undo(original.report.id, other), /No report/)
    const undone = await undo(original.report.id)
    assert.equal(undone.report.status, 'RESOLVED')
    assert.equal(undone.next_allowed_at, original.next_allowed_at)

    // A mistaken selection never blocks the correct icon or another station.
    const police = await submit('police')
    const elsewhere = await submit('delays', 'Euston')
    assert.notEqual(police.report.id, original.report.id)
    assert.notEqual(elsewhere.report.id, original.report.id)
    for (let n = 0; n < 10; n++) {
      const restored = await submit()
      assert.equal(restored.report.id, original.report.id)
      assert.equal(restored.report.status, 'ACTIVE')
      assert.equal(restored.next_allowed_at, original.next_allowed_at)
      await undo(original.report.id)
    }
    assert.equal((await db.query('select count(*)::int as n from public.station_updates')).rows[0].n, 3)
    assert.equal((await states()).find((state) => state.report.id === police.report.id).undone, false)
    assert.equal((await states()).find((state) => state.report.id === elsewhere.report.id).undone, false)
    assert.equal((await states()).find((state) => state.report.id === original.report.id).undone, true)
    assert.equal((await undo(original.report.id)).next_allowed_at, original.next_allowed_at)
    await assert.rejects(db.exec("insert into public.station_updates(kind) values ('report')"), /row-level security/)
    await assert.rejects(db.exec("update public.station_updates set status = 'ACTIVE'"), /permission denied/)

    // A fresh reporting window can start only after this icon's window expires.
    await db.exec("reset role; update public.station_report_icon_submissions set next_allowed_at = now() - interval '1 second' where category = 'delays'; set role anon;")
    assert.notEqual((await submit()).report.id, original.report.id)

    // Account identity, rather than the browser token, scopes signed-in votes.
    await db.exec(`reset role; insert into auth.users values ('${token}'); set role authenticated;`)
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [token])
    const account = await submit()
    assert.equal((await submit('delays', 'Victoria', other)).report.id, account.report.id)
    assert.equal((await undo(account.report.id, other)).report.status, 'RESOLVED')
  } finally { await db.close() }
})

test('canonical cooldown expires in five minutes while reports and idempotent retries remain intact', {
  skip: !process.env.REVIEW_TEST_PGLITE_MODULE,
}, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.REVIEW_TEST_PGLITE_MODULE).href)
  const db = new PGlite()
  const reporter = '00000000-0000-0000-0000-000000000011'
  const otherReporter = '00000000-0000-0000-0000-000000000012'
  const seededReport = '00000000-0000-0000-0000-000000000013'
  const firstRequest = '00000000-0000-0000-0000-000000000021'
  const retryRequest = '00000000-0000-0000-0000-000000000022'
  const secondRequest = '00000000-0000-0000-0000-000000000023'
  const submit = async ({ requestId, category = 'delays', station = 'Victoria', stationId = 'victoria', guest = null }) => (await db.query(
    'select public.submit_station_report($1, $2::jsonb) as state',
    [guest, JSON.stringify({
      station_id: stationId,
      station_name: station,
      category,
      label: category,
      tone: 'amber',
      message: category,
      scope: 'station_wide',
      affected_line_ids: [],
      client_request_id: requestId,
    })],
  )).rows[0].state
  const submissionStates = async () => (await db.query(
    'select public.get_station_report_submission(null) as state',
  )).rows[0].state

  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create table public.stations (id text primary key, name text not null, normalized_name text not null unique);
      create table public.lines (id text primary key, name text not null, normalized_name text not null unique);
      create table public.station_lines (station_id text not null, line_id text not null, valid_to date);
      create table public.reports (
        id uuid primary key default gen_random_uuid(), station_id text not null, reporter_key text not null,
        category text not null, label text, tone text, message text, where_on text, author_id uuid, user_id uuid,
        scope text not null default 'station_wide', status text not null default 'ACTIVE',
        created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
        expires_at timestamptz not null default now() + interval '24 hours'
      );
      create table public.report_lines (report_id uuid not null, line_id text not null);
      create table public.station_updates (
        id uuid primary key default gen_random_uuid(), station_name text, kind text, category text, label text,
        tone text, message text, where_on text, author_id uuid, author_initial text, status text not null default 'ACTIVE',
        confirms integer not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
      );
      create table public.station_report_icon_submissions (
        reporter_key text not null, location_key text not null, category text not null,
        report_id uuid references public.station_updates(id) on delete set null,
        next_allowed_at timestamptz not null default now(), undone boolean not null default false,
        primary key (reporter_key, location_key, category)
      );
      create function public.station_reporter_key(p_guest_token uuid) returns text
        language sql stable as $$ select 'user:' || auth.uid()::text $$;
      insert into public.stations values ('victoria', 'Victoria', 'victoria'), ('euston', 'Euston', 'euston');
      insert into public.lines values ('victoria-line', 'Victoria line', 'victorialine');
      insert into public.station_lines values ('victoria', 'victoria-line', null);
      insert into public.reports (
        id, station_id, reporter_key, category, created_at, expires_at
      ) values (
        '${seededReport}', 'victoria', 'user:seed', 'delays',
        clock_timestamp() - interval '2 minutes', clock_timestamp() + interval '22 hours'
      );
      insert into public.station_updates (id, station_name, kind, category, message)
      values ('${seededReport}', 'Victoria', 'report', 'delays', 'Seeded report');
      insert into public.station_report_icon_submissions (
        reporter_key, location_key, category, report_id, next_allowed_at
      ) values (
        'user:seed', 'station:victoria', 'delays', '${seededReport}', clock_timestamp() + interval '28 minutes'
      );
      grant usage on schema public, auth to anon, authenticated;
    `)
    await db.exec(await readFile(new URL('../supabase/migrations/20261201154700_station_report_five_minute_cooldown.sql', import.meta.url), 'utf8'))

    const backfilled = (await db.query(
      "select submission.next_allowed_at, report.created_at, report.id from public.station_report_icon_submissions submission join public.reports report on report.id = submission.report_id where report.id = $1",
      [seededReport],
    )).rows[0]
    assert.equal(backfilled.id, seededReport)
    assert.ok(Math.abs(Date.parse(backfilled.next_allowed_at) - (Date.parse(backfilled.created_at) + 5 * 60_000)) < 100)
    assert.equal((await db.query('select count(*)::int as n from public.reports')).rows[0].n, 1)

    await db.exec('set role authenticated;')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [reporter])
    await db.exec('reset role; set role anon;')
    await assert.rejects(submit({ requestId: firstRequest }), /permission denied/)
    await db.exec('reset role; set role authenticated;')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [reporter])

    const original = await submit({ requestId: firstRequest, guest: reporter })
    assert.equal(original.station_id, 'victoria')
    assert.equal(original.report.status, 'ACTIVE')
    const remaining = Date.parse(original.next_allowed_at) - Date.now()
    assert.ok(remaining > 4 * 60_000 && remaining <= 5 * 60_000)

    const replay = await submit({ requestId: firstRequest, guest: otherReporter })
    assert.equal(replay.report.id, original.report.id)
    assert.equal(replay.idempotent_replay, true)
    const duplicateTap = await submit({ requestId: retryRequest })
    assert.equal(duplicateTap.report.id, original.report.id)

    const police = await submit({ requestId: '00000000-0000-0000-0000-000000000024', category: 'police' })
    const elsewhere = await submit({ requestId: '00000000-0000-0000-0000-000000000025', station: 'Euston', stationId: 'euston' })
    await db.query(
      "select set_config('request.jwt.claim.sub', $1, false)",
      [otherReporter],
    )
    const otherUser = await submit({ requestId: '00000000-0000-0000-0000-000000000026' })
    assert.notEqual(police.report.id, original.report.id)
    assert.notEqual(elsewhere.report.id, original.report.id)
    assert.notEqual(otherUser.report.id, original.report.id)
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [reporter])
    const independentStates = await submissionStates()
    assert.equal(independentStates.some((entry) => entry.station_id === 'victoria' && entry.report.category === 'police'), true)
    assert.equal(independentStates.some((entry) => entry.station_id === 'euston' && entry.report.category === 'delays'), true)

    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [reporter])
    await db.exec(`reset role; update public.station_report_icon_submissions
      set next_allowed_at = clock_timestamp() - interval '1 second'
      where reporter_key = 'user:${reporter}' and location_key = 'station:victoria' and category = 'delays';
      set role authenticated;`)
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [reporter])
    const beforeNewReport = (await db.query('select count(*)::int as n from public.reports')).rows[0].n
    const stillHistorical = await submissionStates()
    assert.equal(stillHistorical.some((entry) => entry.station_id === 'victoria' && entry.report.category === 'delays'), false)
    assert.equal(stillHistorical.some((entry) => entry.station_id === 'victoria' && entry.report.category === 'police'), true)
    assert.equal(stillHistorical.some((entry) => entry.station_id === 'euston' && entry.report.category === 'delays'), true)
    assert.equal((await db.query('select count(*)::int as n from public.reports')).rows[0].n, beforeNewReport)
    assert.ok((await db.query('select 1 from public.reports where id = $1', [original.report.id])).rows.length)

    const idempotentAfterExpiry = await submit({ requestId: firstRequest })
    assert.equal(idempotentAfterExpiry.report.id, original.report.id)
    const newReport = await submit({ requestId: secondRequest })
    assert.notEqual(newReport.report.id, original.report.id)
    assert.equal((await db.query('select count(*)::int as n from public.reports')).rows[0].n, beforeNewReport + 1)
  } finally { await db.close() }
})
