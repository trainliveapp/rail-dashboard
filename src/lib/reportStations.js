import nationalRail from '../data/nationalRailStations.json' with { type: 'json' }
import { stations } from '../data/mockData.js'

export const normalizeStationSearch = (value) => value
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]/g, '')

const canonicalStationId = (value) => value
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Keep local station names so reports still match the map and journey feeds.
const byName = new Map(stations.map((station) => [
  normalizeStationSearch(station.name), { name: station.name, code: '', canonicalId: station.id },
]))
for (const station of nationalRail.stations) {
  const key = normalizeStationSearch(station.name)
  const existing = byName.get(key)
  byName.set(key, { ...station, name: existing?.name || station.name, canonicalId: existing?.canonicalId })
}

export const reportStations = [...byName.values()]
  .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
  .map((station) => normalizeReportStation(station))

export function normalizeReportStation(station) {
  const aliases = Array.isArray(station.aliases) ? station.aliases : []
  return {
    ...station,
    canonicalId: station.canonicalId || station.id || canonicalStationId(station.name),
    searchName: normalizeStationSearch(station.name),
    searchCode: (station.code || '').toLowerCase(),
    searchAliases: aliases.map(normalizeStationSearch).filter(Boolean),
    searchLocality: normalizeStationSearch(station.locality || station.parent_locality || ''),
    searchNetworks: (station.network_names || []).map(normalizeStationSearch),
  }
}

export function findReportStations(query, source = reportStations) {
  const search = normalizeStationSearch(query)
  if (!search) return source
  return source.filter((station) =>
    station.searchName.includes(search)
    || station.searchCode.includes(search)
    || station.searchAliases.some((alias) => alias.includes(search))
    || station.searchLocality.includes(search)
    || station.searchNetworks.some((network) => network.includes(search))
  ).sort((a, b) =>
    Number(b.searchCode === search) - Number(a.searchCode === search)
    || Number(b.searchName.startsWith(search)) - Number(a.searchName.startsWith(search))
    || a.name.localeCompare(b.name, 'en-GB')
    || (a.locality || '').localeCompare(b.locality || '', 'en-GB')
    || a.canonicalId.localeCompare(b.canonicalId)
  )
}

export function resolveReportStation(query, source = reportStations) {
  const search = normalizeStationSearch(query)
  if (!search) return undefined
  const codeMatches = source.filter((station) => station.searchCode === search)
  if (codeMatches.length) return codeMatches.length === 1 ? codeMatches[0] : undefined
  const nameMatches = source.filter((station) => station.searchName === search)
  if (nameMatches.length) return nameMatches.length === 1 ? nameMatches[0] : undefined
  const aliasMatches = source.filter((station) => station.searchAliases.includes(search))
  return aliasMatches.length === 1 ? aliasMatches[0] : undefined
}
