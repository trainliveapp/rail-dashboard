import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migrationUrl = new URL(
  '../supabase/migrations/20261210120000_import_shared_station_catalogue.sql',
  import.meta.url,
)

test('shared station import preserves unique source-backed station identities', async () => {
  const migration = await readFile(migrationUrl, 'utf8')
  const payload = migration.match(
    /insert into station_catalogue_import\s+select\s+\*\s+from jsonb_to_recordset\(('(?:''|[^'])*')::jsonb\)\s+as row\(/,
  )
  assert.ok(payload, 'migration should contain the reproducible catalogue payload')
  const stations = JSON.parse(payload[1].slice(1, -1).replace(/''/g, "'"))

  assert.ok(stations.length > 3500)
  assert.equal(new Set(stations.map((station) => station.id)).size, stations.length)
  assert.ok(stations.every((station) => station.name && station.mode && station.modes.length))
  assert.ok(stations.every((station) => station.source_identifiers.length))
  assert.ok(stations.some((station) => station.code === 'BET' && station.id === 'nationalrail-bet'))
  assert.ok(stations.some((station) => station.id === 'bethnal-green' && station.mode === 'underground'))
  assert.ok(stations.some((station) => station.modes.includes('tram')))
  assert.ok(stations.some((station) => station.modes.includes('metro')))
})

test('shared catalogue migration is repeatable and retains source-absent stations', async () => {
  const migration = await readFile(migrationUrl, 'utf8')

  assert.match(migration, /on conflict \(id\) do update set/)
  assert.match(migration, /set is_active = false/)
  assert.match(migration, /stations_map_bounds_idx/)
  assert.match(migration, /create or replace function public\.search_stations/)
  assert.match(migration, /create or replace function public\.get_stations_in_bounds/)
  assert.match(migration, /create or replace function public\.get_station_report_category_summary/)
  assert.match(migration, /create or replace function public\.submit_station_report/)
  assert.match(migration, /if auth\.uid\(\) is null then/)
  assert.match(migration, /client_request_id/)
  assert.match(migration, /pg_advisory_xact_lock/)
  assert.match(migration, /grant execute on function public\.submit_station_report\(uuid, jsonb\) to authenticated/)
  assert.doesNotMatch(migration, /grant execute on function public\.submit_station_report\(uuid, jsonb\) to anon/)
  assert.match(migration, /where id = station_id and is_active/)
  assert.match(migration, /create or replace function public\.undo_station_report/)
  assert.match(migration, /update public\.reports set status = 'RESOLVED'/)
  assert.doesNotMatch(migration, /delete from public\.(?:stations|reports|station_ratings)/i)
})

test('migration delivery includes paginated search and operator-pairing audit', async () => {
  const operatorMigration = await readFile(
    new URL('../supabase/migrations/20261212000000_station_operator_audit_catalogue.sql', import.meta.url),
    'utf8',
  )

  assert.match(operatorMigration, /create table if not exists public\.operators/)
  assert.match(operatorMigration, /create table if not exists public\.station_operators/)
  assert.match(operatorMigration, /primary key \(station_id, operator_id\)/)
  assert.match(operatorMigration, /p_offset integer default 0/)
  assert.match(operatorMigration, /offset greatest\(coalesce\(p_offset, 0\), 0\)/)
  assert.match(operatorMigration, /get_station_operator_audit/)
})

test('regression CRS records are present in the shared migration', async () => {
  const migration = await readFile(migrationUrl, 'utf8')
  for (const code of ['ISL', 'MTL', 'SYL', 'NSH', 'KWB', 'BNI', 'RMD']) {
    assert.match(migration, new RegExp(`"code":"${code}"`))
  }
})
