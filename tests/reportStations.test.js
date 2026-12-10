import assert from 'node:assert/strict'
import test from 'node:test'
import nationalRail from '../src/data/nationalRailStations.json' with { type: 'json' }
import { stations } from '../src/data/mockData.js'
import { findReportStations, normalizeReportStation, reportStations, resolveReportStation } from '../src/lib/reportStations.js'

test('the browse list contains every downloaded station and existing map station', () => {
  assert.ok(nationalRail.stations.length > 2600)
  assert.equal(findReportStations('').length, reportStations.length)
  for (const station of nationalRail.stations) {
    assert.equal(resolveReportStation(station.code)?.code, station.code)
  }
  for (const station of stations) {
    assert.equal(resolveReportStation(station.name)?.name, station.name)
    assert.equal(resolveReportStation(station.name)?.canonicalId, station.id)
  }
  assert.equal(new Set(reportStations.map((s) => s.searchName)).size, reportStations.length)
  assert.deepEqual(reportStations.map((s) => s.name), reportStations.map((s) => s.name).sort((a, b) => a.localeCompare(b, 'en-GB')))
})

test('search finds stations across Great Britain and prioritizes exact codes', () => {
  for (const [query, code] of [['Birmingham New', 'BHM'], ['Cardiff Central', 'CDF'], ['Glasgow Central', 'GLC'], ['Edinburgh', 'EDB'], ['Penzance', 'PNZ']]) {
    assert.ok(findReportStations(query).some((station) => station.code === code))
  }
  assert.equal(findReportStations(' vic ')[0].code, 'VIC')
  assert.equal(resolveReportStation('bhm').name, 'Birmingham New Street')
  assert.equal(resolveReportStation("London King's Cross").code, 'KGX')
  assert.equal(resolveReportStation('Birmingham New Street').canonicalId, 'birmingham-new-street')
})

test('partial or unknown station names cannot be submitted', () => {
  assert.equal(resolveReportStation(''), undefined)
  assert.equal(resolveReportStation('London'), undefined)
  assert.equal(resolveReportStation('not a real station'), undefined)
  assert.deepEqual(findReportStations('not a real station'), [])
})

test('same-name records remain distinct and require an explicit choice', () => {
  const choices = [
    normalizeReportStation({
      id: 'rail-bethnal-green',
      name: 'Bethnal Green',
      code: 'BHG',
      locality: 'Bethnal Green',
      network_names: ['National Rail'],
      aliases: ['Bethnal Green Rail Station'],
    }),
    normalizeReportStation({
      id: 'tube-bethnal-green',
      name: 'Bethnal Green',
      locality: 'Bethnal Green',
      network_names: ['London Underground'],
      aliases: ['Bethnal Green Underground Station'],
    }),
  ]

  assert.equal(findReportStations('bethnal green', choices).length, 2)
  assert.equal(findReportStations('underground', choices)[0].canonicalId, 'tube-bethnal-green')
  assert.equal(resolveReportStation('Bethnal Green', choices), undefined)
  assert.equal(resolveReportStation('BHG', choices).canonicalId, 'rail-bethnal-green')
  assert.equal(resolveReportStation('Bethnal Green Underground Station', choices).canonicalId, 'tube-bethnal-green')
})
