import { isSupabaseConfigured, supabase } from './supabaseClient'
import { normalizeReportStation, reportStations } from './reportStations'

let catalogueRequest

export function getStationCatalogue() {
  if (!isSupabaseConfigured) return Promise.resolve(reportStations)
  if (!catalogueRequest) {
    catalogueRequest = supabase.rpc('search_stations', {
      p_query: '',
      p_limit: 10000,
    }).then(({ data, error }) => {
      if (error) throw new Error(`Could not load the station catalogue: ${error.message}`)
      const catalogue = (data || []).map(normalizeReportStation)
      if (!catalogue.length) return reportStations
      return catalogue
    }).catch((error) => {
      catalogueRequest = null
      throw error
    })
  }
  return catalogueRequest
}

export async function getStationsInBounds(bounds) {
  if (!isSupabaseConfigured) return []
  const { data, error } = await supabase.rpc('get_stations_in_bounds', {
    p_min_lat: bounds.minLat,
    p_max_lat: bounds.maxLat,
    p_min_lng: bounds.minLng,
    p_max_lng: bounds.maxLng,
  })
  if (error) throw new Error(`Could not load station markers: ${error.message}`)
  return (data || []).map((station) => ({
    ...station,
    lat: station.latitude,
    lng: station.longitude,
    lines: Array.isArray(station.lines) ? station.lines : [],
  }))
}
