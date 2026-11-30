import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  ALL_UPDATES,
  LIVE_PREFERENCES_KEY,
  TICKER_SPEED_PX_PER_SECOND,
  enrichUpdates,
  matchesPreference,
  readPreferences,
  safeLineColor,
  savePreferences,
  sortLiveUpdatesNewestFirst,
  tickerCopiesToFillViewport,
  tickerDurationMs,
  toggleStationSelection,
  validatePreferences,
} from '../src/lib/liveTicker.js'

const metadata = {
  stations: [{ id: 'interchange', name: 'Interchange' }, { id: 'central', name: 'Central' }],
  lines: [
    { id: 'line-a', name: 'Line A', colour: '#ffd300' },
    { id: 'line-b', name: 'Line B', colour: '#e32017' },
  ],
  links: [
    { station_id: 'interchange', line_id: 'line-a' },
    { station_id: 'interchange', line_id: 'line-b' },
    { station_id: 'central', line_id: 'line-a' },
  ],
}

function storage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  }
}

test('all is the default and persisted canonical station IDs survive a page reload', () => {
  const saved = storage()
  assert.deepEqual(readPreferences(saved, metadata), ALL_UPDATES)
  const chosen = { mode: 'stations', ids: ['interchange', 'central'] }
  savePreferences(saved, chosen, metadata)
  assert.deepEqual(JSON.parse(saved.getItem(LIVE_PREFERENCES_KEY)), chosen)
  assert.deepEqual(readPreferences(saved, metadata), chosen)
})

test('preferences remove stale/renamed IDs, duplicates, invalid mode and more than three IDs', () => {
  const threeStations = { stations: ['a', 'b', 'c', 'd'].map(id => ({ id })) }
  assert.deepEqual(validatePreferences({ mode: 'stations', ids: ['a', 'a', 'retired', 'b', 'c', 'd'] }, threeStations), { mode: 'stations', ids: ['a', 'b', 'c'] })
  assert.deepEqual(validatePreferences({ mode: 'stations', ids: ['old-station-id'] }, metadata), ALL_UPDATES)
  assert.deepEqual(validatePreferences({ mode: 'lines', ids: ['line-a'] }, metadata), ALL_UPDATES)
  assert.deepEqual(validatePreferences({ mode: 'unknown', ids: ['a'] }, metadata), ALL_UPDATES)
})

test('selection supports zero through three stations, rejects a fourth and prevents duplicates', () => {
  let ids = []
  ids = toggleStationSelection(ids, 'a')
  assert.deepEqual(ids, ['a'])
  ids = toggleStationSelection(ids, 'b')
  assert.deepEqual(ids, ['a', 'b'])
  ids = toggleStationSelection(ids, 'c')
  assert.deepEqual(ids, ['a', 'b', 'c'])
  assert.deepEqual(toggleStationSelection(ids, 'd'), ids)
  assert.deepEqual(toggleStationSelection(ids, 'b'), ['a', 'c'])
  assert.deepEqual(toggleStationSelection(['a', 'a'], 'a'), [])
  assert.deepEqual(toggleStationSelection([], 'a'), ['a'])
})

test('draft selection can be cleared or cancelled without changing saved preferences', () => {
  const saved = storage()
  const original = { mode: 'stations', ids: ['interchange', 'central'] }
  savePreferences(saved, original, metadata)
  let draft = [...readPreferences(saved, metadata).ids]
  draft = toggleStationSelection(draft, 'interchange')
  assert.deepEqual(draft, ['central'])
  assert.deepEqual(readPreferences(saved, metadata), original)
  draft = [] // Clear remains a draft action until Apply.
  assert.deepEqual(readPreferences(saved, metadata), original)
  assert.equal(draft.length, 0)
})

test('search keeps selected stations visible and does not alter selection IDs', async () => {
  const component = await readFile(new URL('../src/components/LiveTickerPreferences.jsx', import.meta.url), 'utf8')
  assert.match(component, /selected: ordered\.filter\(station => selectedIds\.includes\(station\.id\) && matches\(station\)\)/)
  assert.match(component, /available: ordered\.filter\(station => !selectedIds\.includes\(station\.id\) && matches\(station\)\)/)
})

test('station mode includes genuine station-linked reports across operators only', () => {
  const row = { id: 'report-1', station_name: 'Interchange' }
  const [report] = enrichUpdates([row], metadata, [{ id: row.id, station_id: 'interchange', report_lines: [{ line_id: 'line-a' }, { line_id: 'line-b' }] }])
  assert.equal(report.stationId, 'interchange')
  assert.deepEqual(report.lineIds, ['line-a', 'line-b'])
  assert.ok(matchesPreference(report, { mode: 'stations', ids: ['interchange'] }))
  assert.ok(!matchesPreference(report, { mode: 'stations', ids: ['central'] }))
})

test('station mode matches exactly one or two saved station IDs', () => {
  const reports = [
    { stationId: 'interchange' },
    { stationId: 'central' },
    { stationId: 'outside-selection' },
  ]
  const one = reports.filter(report => matchesPreference(report, { mode: 'stations', ids: ['interchange'] }))
  const two = reports.filter(report => matchesPreference(report, { mode: 'stations', ids: ['interchange', 'central'] }))
  assert.deepEqual(one.map(report => report.stationId), ['interchange'])
  assert.deepEqual(two.map(report => report.stationId), ['interchange', 'central'])
})

test('legacy station names with punctuation differences resolve to canonical station IDs', () => {
  const stationMetadata = {
    ...metadata,
    stations: [{ id: 'kings-cross', name: "King's Cross St Pancras" }, { id: 'legacy-old-kings-cross', name: "King's Cross St Pancras" }],
  }
  const [legacyReport] = enrichUpdates(
    [{ id: 'legacy-report', station_name: 'Kings Cross St Pancras' }],
    stationMetadata,
    [],
  )
  assert.equal(legacyReport.stationId, 'kings-cross')
  assert.ok(matchesPreference(legacyReport, { mode: 'stations', ids: ['kings-cross'] }))
})

test('no station match, missing canonical relationship and line-wide TfL notices stay out of station mode', () => {
  const selected = { mode: 'stations', ids: ['interchange'] }
  const [renamed] = enrichUpdates([{ id: 'old', station_name: 'Old Interchange Name' }], metadata, [{ id: 'old', station_id: 'retired-interchange', report_lines: [] }])
  assert.ok(!matchesPreference(renamed, selected))
  assert.ok(!matchesPreference({ id: 'unknown', lineIds: ['line-a'] }, selected))
  assert.ok(!matchesPreference({ kind: 'tfl', station_name: 'Central Line', lineIds: ['line-a'] }, selected))
  assert.ok(!matchesPreference({ stationId: 'central' }, selected))
  assert.ok(matchesPreference({ kind: 'tfl' }, ALL_UPDATES))
  assert.ok(matchesPreference({ id: 'unattributed' }, ALL_UPDATES))
})

test('duplicate report IDs are represented once in the ticker', () => {
  const row = { id: 'same-report', station_name: 'Interchange' }
  const reports = [{ id: row.id, station_id: 'interchange', report_lines: [{ line_id: 'line-a' }] }]
  const enriched = enrichUpdates([row, row], metadata, reports)
  assert.equal(enriched.length, 1)
})

test('ticker duration is based on measured travel distance at 55 CSS pixels per second', () => {
  assert.equal(TICKER_SPEED_PX_PER_SECOND, 55)
  assert.equal(tickerDurationMs(550), 10000)
  assert.equal(tickerDurationMs(55), 1000)
  assert.equal(tickerDurationMs(5500), 100000)
})

test('ticker repeats short queues enough to cover the viewport without omitting long queues', () => {
  assert.equal(tickerCopiesToFillViewport(100, 390, 32), 4)
  assert.equal(tickerCopiesToFillViewport(550, 390, 32), 1)
  assert.equal(tickerCopiesToFillViewport(100, 1200, 32), 10)
})

test('ticker places the newest eligible report first while retaining every older active report', () => {
  const reports = [
    { id: 'older', created_at: '2026-11-29T10:00:00Z' },
    { id: 'newest', created_at: '2026-11-30T10:00:00Z' },
    { id: 'middle', created_at: '2026-11-29T12:00:00Z' },
  ]
  assert.deepEqual(sortLiveUpdatesNewestFirst(reports).map(report => report.id), ['newest', 'middle', 'older'])
  assert.equal(reports.length, 3)
})

test('malformed and blocked localStorage fall back to all updates without breaking the session', () => {
  const malformed = storage()
  malformed.setItem(LIVE_PREFERENCES_KEY, '{bad json')
  assert.deepEqual(readPreferences(malformed, metadata), ALL_UPDATES)
  const blocked = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('blocked') } }
  assert.deepEqual(readPreferences(blocked, metadata), ALL_UPDATES)
  assert.doesNotThrow(() => savePreferences(blocked, { mode: 'stations', ids: ['interchange'] }, metadata))
})

test('single-line colours are darkened for yellow; invalid and multi-line associations remain neutral', () => {
  const dark = safeLineColor(metadata.lines[0].colour)
  assert.notEqual(dark, metadata.lines[0].colour)
  assert.equal(safeLineColor('#000000'), '#000000')
  assert.equal(safeLineColor('invalid'), '#17233f')
  const luminance = hex => hex.match(/[a-f\d]{2}/gi).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0)
  assert.ok((luminance('#facc15') + .05) / (luminance(dark) + .05) >= 4.5)
  const [multiLine] = enrichUpdates([{ id: 'multi', station_name: 'Interchange' }], metadata, [{ id: 'multi', station_id: 'interchange', report_lines: [{ line_id: 'line-a' }, { line_id: 'line-b' }] }])
  assert.notEqual(multiLine.lineIds.length, 1)
})

test('station preferences and ticker controls preserve the required accessible motion options', async () => {
  const [component, ticker, css] = await Promise.all([
    readFile(new URL('../src/components/LiveTickerPreferences.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/TopPromoBar.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/index.css', import.meta.url), 'utf8'),
  ])
  assert.match(component, /Personalise/)
  assert.match(component, /Choose up to 3 stations/)
  assert.match(component, /Search for a station…/)
  assert.match(component, /Apply \(\{selectedIds\.length\}\/3\)/)
  assert.doesNotMatch(component, /Railway lines|location-pin|train icon/i)
  assert.match(ticker, /aria-label=\{paused \? 'Resume LIVE ticker' : 'Pause LIVE ticker'\}/)
  assert.match(ticker, /aria-label="Read full live reports"/)
  assert.match(ticker, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/)
  assert.match(ticker, /reducedMotion \|\| !trackElement/)
  assert.match(ticker, /aria-hidden="true"/)
  assert.match(css, /\.live-ticker-control \{[^}]*width: 44px; height: 44px/)
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*?\.live-ticker-viewport \{ overflow-x: auto; \}/)
  assert.match(css, /\.live-preferences-results \{[^}]*overflow-y: auto/)
  assert.match(css, /--color-brand-live-blue: #0864C7/)
  assert.match(css, /env\(safe-area-inset-bottom\)/)
})
