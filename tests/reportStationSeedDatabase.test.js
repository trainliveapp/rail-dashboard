import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { reportStations } from '../src/lib/reportStations.js'

const migrationUrl = new URL(
  '../supabase/migrations/20261209190000_seed_national_rail_reporting_stations.sql',
  import.meta.url,
)

test('database migration roster matches coded frontend reporting stations', async () => {
  const migration = await readFile(migrationUrl, 'utf8')
  const payload = migration.match(/\$national_rail_roster\$([\s\S]*?)\$national_rail_roster\$::jsonb/)
  assert.ok(payload, 'migration should contain its canonical station roster')

  const expected = reportStations
    .filter((station) => station.code)
    .map(({ canonicalId, name, code }) => ({ id: canonicalId, name, code }))
  const seeded = JSON.parse(payload[1])

  assert.deepEqual(seeded, expected)
  assert.equal(new Set(seeded.map((station) => station.id)).size, seeded.length)
  assert.deepEqual(seeded.find((station) => station.name === 'Aberdare'), {
    id: 'aberdare',
    name: 'Aberdare',
    code: 'ABA',
  })
})

test('National Rail reporting stations are seeded with frontend IDs and legacy references are preserved', {
  skip: !process.env.REVIEW_TEST_PGLITE_MODULE,
}, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.REVIEW_TEST_PGLITE_MODULE).href)
  const db = new PGlite()
  const reportId = '00000000-0000-0000-0000-000000000101'
  const reviewId = '00000000-0000-0000-0000-000000000102'
  const canonicalReviewId = '00000000-0000-0000-0000-000000000104'

  try {
    await db.exec(`
      create table public.stations (
        id text primary key,
        name text not null,
        normalized_name text generated always as
          (lower(regexp_replace(trim(name), '[^a-zA-Z0-9]+', '', 'g'))) stored unique,
        code text,
        latitude double precision,
        longitude double precision
      );
      create table public.lines (id text primary key, name text not null);
      create table public.station_lines (
        station_id text not null references public.stations(id) on delete cascade,
        line_id text not null references public.lines(id),
        valid_from date not null default current_date,
        valid_to date,
        primary key (station_id, line_id)
      );
      create table public.reports (
        id uuid primary key,
        station_id text not null references public.stations(id)
      );
      create table public.station_ratings (
        id uuid primary key,
        station_id text not null,
        user_id uuid,
        superseded_at timestamptz
      );
      create unique index station_ratings_one_current_review
        on public.station_ratings (station_id, user_id)
        where superseded_at is null and user_id is not null;
      create table public.station_report_icon_submissions (
        reporter_key text not null,
        location_key text not null,
        category text not null,
        report_id uuid,
        next_allowed_at timestamptz not null,
        undone boolean not null default false,
        primary key (reporter_key, location_key, category)
      );
      create table public.station_updates (id uuid primary key);
      insert into public.stations (id, name) values ('legacy-aberdare', 'Aberdare');
      insert into public.lines (id, name) values ('valley-lines', 'Valley Lines');
      insert into public.station_lines (station_id, line_id)
        values ('legacy-aberdare', 'valley-lines');
      insert into public.reports (id, station_id)
        values ('${reportId}', 'legacy-aberdare');
      insert into public.station_ratings (id, station_id, user_id)
        values ('${reviewId}', 'legacy-aberdare', '00000000-0000-0000-0000-000000000103');
      insert into public.station_ratings (id, station_id, user_id)
        values ('${canonicalReviewId}', 'aberdare', '00000000-0000-0000-0000-000000000103');
      insert into public.station_report_icon_submissions
        (reporter_key, location_key, category, report_id, next_allowed_at)
        values ('user:test', 'station:legacy-aberdare', 'delays', '${reportId}', now() + interval '4 minutes');
      insert into public.station_report_icon_submissions
        (reporter_key, location_key, category, next_allowed_at)
        values ('user:test', 'station:aberdare', 'delays', now() + interval '8 minutes');
    `)

    const migration = await readFile(migrationUrl, 'utf8')
    await db.exec(migration)
    await db.exec(migration)

    const station = (await db.query(
      "select id, name, code from public.stations where normalized_name = 'aberdare'",
    )).rows[0]
    assert.deepEqual(station, { id: 'aberdare', name: 'Aberdare', code: 'ABA' })
    assert.equal((await db.query('select count(*)::int as count from public.stations')).rows[0].count,
      reportStations.filter((entry) => entry.code).length)
    assert.equal((await db.query('select station_id from public.reports where id = $1', [reportId])).rows[0].station_id, 'aberdare')
    assert.equal((await db.query('select station_id from public.station_lines where line_id = $1', ['valley-lines'])).rows[0].station_id, 'aberdare')
    assert.equal((await db.query('select station_id from public.station_ratings where id = $1', [reviewId])).rows[0].station_id, 'aberdare')
    assert.ok((await db.query('select superseded_at from public.station_ratings where id = $1', [reviewId])).rows[0].superseded_at)
    assert.equal((await db.query('select count(*)::int as count from public.station_ratings where station_id = $1 and superseded_at is null', ['aberdare'])).rows[0].count, 1)
    assert.equal((await db.query(
      "select location_key from public.station_report_icon_submissions where report_id = $1",
      [reportId],
    )).rows[0].location_key, 'station:aberdare')
    assert.equal((await db.query(
      "select count(*)::int as count from public.station_report_icon_submissions where reporter_key = 'user:test' and location_key = 'station:aberdare' and category = 'delays'",
    )).rows[0].count, 1)
    assert.equal((await db.query("select count(*)::int as count from public.stations where id = 'legacy-aberdare'")).rows[0].count, 0)
  } finally {
    await db.close()
  }
})
