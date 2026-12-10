import { isReliableMapLocation } from '../lib/mapLocation'
import { lazy, Suspense, useRef, useEffect, useState, useMemo, useCallback } from 'react'
import { MapContainer, TileLayer, Pane, Polyline, Marker, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet-rotate'
import navigationIconUrl from '../assets/station-live-navigation-clean.svg'
import { LocateFixed, Flag, Plus, Minus, CheckCircle2 } from 'lucide-react'
import { lines, housingPins, coffeePins, liveEventPin, stations } from '../data/mockData'
import { getStationScores, subscribeToStationScores } from '../lib/stationRatings'
import { getStationsInBounds } from '../lib/stationCatalogue'
import { isSupabaseConfigured } from '../lib/supabaseClient'
import ReportIssueModal from './ReportIssueModal'
import StationPopup from './StationPopup'
import { animateHeadingUp } from '../lib/travelHeading'
import { attachCooperativeMapGestures } from '../lib/cooperativeMapGestures'
import { chooseRatingBadgePlacement } from '../lib/stationRatingMarkerLayout'

const MapRailLines = lazy(() => import('./MapRailLines'))

const CENTER = [51.5246, -0.1339]
const MAP_THEMES = {
  light: {
    label: 'Light map',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  dark: {
    label: 'Dark map',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ',
  },
}
const RAILWAY_TILES = 'https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png'
const lineColors = { victoria: '#0098D4', jubilee: '#A0A5A9', central: '#DC241F', northern: '#1A1A1A', piccadilly: '#003688' }

// A journey's line highlight should only light up the stretch of track
// actually being used, not the entire line across London, this bounds the
// segments rendered to the area around the journey's own points, with a
// little padding so the highlighted line doesn't end abruptly right at a
// station.
function boundsFromPoints(points, paddingDeg = 0.02) {
  const lats = points.map((p) => p[0])
  const lngs = points.map((p) => p[1])
  return {
    minLat: Math.min(...lats) - paddingDeg,
    maxLat: Math.max(...lats) + paddingDeg,
    minLng: Math.min(...lngs) - paddingDeg,
    maxLng: Math.max(...lngs) + paddingDeg,
  }
}
// The supplied artwork points northeast; offset it to north before applying GPS heading.
function liveArrowIcon() {
  return L.divIcon({
    html: `<div style="width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
      <div style="width:34px;height:34px;border-radius:9999px;background:rgba(37,99,235,0.18);position:absolute;"></div>
      <div data-travel-arrow style="width:28px;height:28px;transform:rotate(0deg);">
        <img src="${navigationIconUrl}" alt="Direction of travel" width="28" height="28" draggable="false" style="display:block;transform:rotate(-45deg);filter:drop-shadow(0 1px 4px rgba(0,0,0,.4));" />
      </div>
    </div>`,
    className: 'live-location-arrow',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  })
}

const svg = (inner, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`


const ICONS = {
  metro: svg('<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>'),
  delay: svg('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
  crowding: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>'),
  home: svg('<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', 15),
  coffee: svg('<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>', 15),
  music: svg('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', 15),
  building: svg('<path d="M10 12h4"/><path d="M10 8h4"/><path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2"/><path d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/>', 15),
  bike: svg('<circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/>', 15),
}

function badgeIcon(type, color, size = 28) {
  return L.divIcon({
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)">${ICONS[type]}</div>`,
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

function priceIcon(price) {
  return L.divIcon({
    html: `<div style="display:flex;align-items:center;gap:6px;">
      <div style="width:28px;height:28px;border-radius:9999px;background:#0d9488;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.3);flex-shrink:0;">${ICONS.home}</div>
      <div style="background:white;padding:4px 10px;border-radius:9999px;font-size:12px;font-weight:600;color:#0f172a;box-shadow:0 1px 4px rgba(0,0,0,.15);white-space:nowrap;">${price}</div>
    </div>`,
    className: '',
    iconSize: [140, 28],
    iconAnchor: [14, 14],
  })
}

function endpointIcon(kind) {
  const isStart = kind === 'start'
  const color = isStart ? '#16a34a' : '#0f172a'
  const label = isStart ? 'Start' : 'End'
  const inner = isStart
    ? svg('<circle cx="12" cy="12" r="6" fill="white" stroke="none"/>', 14)
    : svg('<path d="M4 22V4"/><path d="M4 5h13l-2.5 3.5L17 12H4"/>', 16)
  return L.divIcon({
    html: `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;">
      <div style="background:white;padding:2px 8px;border-radius:9999px;font-size:11px;font-weight:700;color:${color};box-shadow:0 1px 4px rgba(0,0,0,.3);white-space:nowrap;">${label}</div>
      <div style="width:26px;height:26px;border-radius:9999px;background:${color};display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.4);border:3px solid white;">${inner}</div>
    </div>`,
    className: '',
    iconSize: [60, 48],
    iconAnchor: [30, 48],
  })
}

function stationIcon(score, size = 18) {
  const overallScore = Number(score?.overallScore)
  const hasRating = Number(score?.ratingCount) > 0 && Number.isFinite(overallScore)
  const rating = hasRating ? overallScore.toFixed(1) : null
  return L.divIcon({
    html: `<div class="station-marker-layout" style="--station-marker-size:${size}px">
      <div class="station-marker-train">${ICONS.metro}</div>
      ${rating
        ? `<span class="station-marker-rating" data-placement="right" aria-label="Station rating ${rating} out of 5">★ ${rating}</span>`
        : '<span class="station-marker-rating station-marker-unrated" data-placement="right" aria-label="Not yet rated">Rate</span>'}
    </div>`,
    className: 'station-marker-icon',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

function screenRect(element) {
  if (!element) return null
  const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
  return width > 0 && height > 0 ? { left, top, right, bottom } : null
}

function overlapsViewport(rect, viewport, padding = 0) {
  return rect.right >= viewport.left - padding &&
    rect.left <= viewport.right + padding &&
    rect.bottom >= viewport.top - padding &&
    rect.top <= viewport.bottom + padding
}

function StationRatingLayout({ layoutVersion }) {
  const map = useMap()

  useEffect(() => {
    const container = map.getContainer()
    const mapPanel = container.closest('.map-panel')
    if (!mapPanel) return undefined

    let timer = null
    let lastLayoutAt = 0
    let lastSize = `${container.clientWidth}x${container.clientHeight}`

    const layout = () => {
      const viewportRect = screenRect(container)
      if (!viewportRect) return

      const entries = [...container.querySelectorAll('.leaflet-marker-icon.station-marker-icon')]
        .map((root) => ({
          badge: root.querySelector('.station-marker-rating'),
          marker: screenRect(root.querySelector('.station-marker-train')),
        }))
        .filter((entry) => entry.marker)
      const nearbyEntries = entries.filter((entry) => overlapsViewport(entry.marker, viewportRect, 96))
      const markerObstacles = nearbyEntries.map((entry) => entry.marker)
      const fixedObstacles = [
        ...mapPanel.querySelectorAll('.leaflet-tooltip, .leaflet-popup, .leaflet-control, .map-controls button, .report-banner-in, .map-location-toast, .map-gesture-hint'),
      ]
      const pageRoot = mapPanel.closest('.homepage') || mapPanel.parentElement
      if (pageRoot) {
        fixedObstacles.push(...pageRoot.querySelectorAll('.community-check-notification, [data-community-check-notification]'))
      }
      const otherMarkerObstacles = [
        ...container.querySelectorAll('.leaflet-marker-icon:not(.station-marker-icon)'),
      ].map(screenRect)
      const obstacles = [
        ...markerObstacles,
        ...fixedObstacles.map(screenRect),
        ...otherMarkerObstacles,
      ].filter(Boolean)
      const placed = []

      for (const entry of nearbyEntries) {
        if (!entry.badge) continue
        const { width, height } = entry.badge.getBoundingClientRect()
        const result = width && height ? chooseRatingBadgePlacement({
          markerRect: entry.marker,
          badgeSize: { width, height },
          viewportRect,
          obstacles: obstacles.filter((obstacle) => obstacle !== entry.marker),
          reserved: placed,
        }) : null
        entry.badge.dataset.placement = result?.placement || 'hidden'
        if (result) placed.push(result.rect)
      }

      for (const entry of entries) {
        if (entry.badge && !nearbyEntries.includes(entry)) entry.badge.dataset.placement = 'hidden'
      }
    }

    const schedule = () => {
      const delay = 80 - (performance.now() - lastLayoutAt)
      if (delay <= 0) {
        if (timer !== null) window.clearTimeout(timer)
        timer = null
        lastLayoutAt = performance.now()
        layout()
      } else if (timer === null) {
        timer = window.setTimeout(() => {
          timer = null
          lastLayoutAt = performance.now()
          layout()
        }, delay)
      }
    }

    const onResize = () => {
      const size = `${container.clientWidth}x${container.clientHeight}`
      if (size !== lastSize) {
        lastSize = size
        map.invalidateSize({ pan: false, debounceMoveend: true })
      }
      schedule()
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    observer?.observe(container)
    observer?.observe(mapPanel)
    if (mapPanel.parentElement) observer?.observe(mapPanel.parentElement)

    map.on('move zoom rotate resize popupopen popupclose layeradd layerremove', schedule)
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    document.fonts?.addEventListener('loadingdone', schedule)
    document.fonts?.ready.then(schedule)
    schedule()

    return () => {
      if (timer !== null) window.clearTimeout(timer)
      observer?.disconnect()
      map.off('move zoom rotate resize popupopen popupclose layeradd layerremove', schedule)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
      document.fonts?.removeEventListener('loadingdone', schedule)
    }
  }, [map, layoutVersion])

  return null
}

function ratingIcon(rating, color = '#7f1d1d') {
  return L.divIcon({
    html: `<div style="position:relative;width:36px;height:36px;">
      <div style="width:32px;height:32px;border-radius:9999px;background:${color};display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.3);">${ICONS.coffee}</div>
      <div style="position:absolute;top:-8px;right:-20px;background:white;padding:2px 6px;border-radius:9999px;font-size:10px;font-weight:600;color:#0f172a;box-shadow:0 1px 3px rgba(0,0,0,.25);white-space:nowrap;">★ ${rating}</div>
    </div>`,
    className: '',
    iconSize: [36, 36],
    iconAnchor: [16, 16],
  })
}

const hotelPins = [
  { lat: 51.52322, lng: -0.11343 },
  { lat: 51.51402, lng: -0.14103 },
]

const cycleParkingPins = [
  { lat: 51.52667, lng: -0.12033 },
  { lat: 51.51816, lng: -0.13183 },
]

function MapBridge({ mapRef }) {
  const map = useMap()
  useEffect(() => {
    mapRef.current = map
  }, [map, mapRef])
  return null
}

// Pans/zooms to fit every station touched by the planned journey (not just
// the two endpoints, changes can bow a route well away from a straight
// line between them), whenever a new journey comes in from the sheet.
// Padding is asymmetric on purpose: the journey sheet covers roughly the
// bottom half of this container while results are showing, so a route
// framed with even padding would end up with its lower half tucked behind
// it. Biasing padding toward the bottom keeps the route inside the part of
// the map that's actually visible.
function RouteFit({ points }) {
  const map = useMap()
  useEffect(() => {
    if (!points || points.length === 0) return
    if (points.length === 1) {
      map.flyTo(points[0], 16, { duration: 0.75 })
      return
    }
    map.flyToBounds(L.latLngBounds(points), {
      paddingTopLeft: [40, 40],
      paddingBottomRight: [40, 260],
      maxZoom: 16,
      duration: 0.75,
    })
  }, [points, map])
  return null
}

// Keeps the live position marker in view as it updates, panning at the
// current zoom level rather than resetting it, this is meant to feel like a
// gentle continuous follow, not the (comparatively jarring) fit-to-bounds
// RouteFit does when a journey is first planned or a different route is
// picked. Stops following the moment the user manually drags the map, so it
// never fights their own panning, that's what MapInteractionWatcher is for.
function LiveFollow({ lat, lng, suspended }) {
  const map = useMap()
  useEffect(() => {
    if (lat == null || lng == null || suspended) return
    map.panTo([lat, lng], { animate: false })
  }, [lat, lng, suspended, map])
  return null
}

// Markers and tooltips remain in the plugin's upright pane. Only the
// direction arrow adds the current map bearing to its geographic heading.
function HeadingUp({ location, suspended }) {
  const map = useMap()
  useEffect(() => {
    if (suspended || !location?.moving || !Number.isFinite(location.heading)) return
    return animateHeadingUp(map, location.heading)
  }, [map, location, suspended])
  return null
}

function LiveDirectionMarker({ location, stale }) {
  const map = useMap()
  const marker = useRef(null)
  const icon = useMemo(() => liveArrowIcon(), [])
  useEffect(() => {
    const align = () => {
      const arrow = marker.current?.getElement()?.querySelector('[data-travel-arrow]')
      if (arrow) arrow.style.transform = `rotate(${(location.heading ?? 0) + map.getBearing()}deg)`
    }
    align()
    map.on('rotate', align)
    return () => map.off('rotate', align)
  }, [map, location.heading])
  return <Marker ref={marker} position={[location.lat, location.lng]} icon={icon} interactive={false} keyboard={false} opacity={stale ? 0.45 : 1} title={stale ? "Last known location (GPS unavailable)" : "Current location"} zIndexOffset={1000} />
}

function MapInteractionWatcher({ onUserDrag }) {
  useMapEvents({
    dragstart: () => onUserDrag(),
  })
  return null
}

function ZoomTracker({ onZoomChange }) {
  const map = useMapEvents({
    zoomend: () => onZoomChange(map.getZoom()),
  })
  return null
}

function StationViewportTracker({ onViewportChange }) {
  const map = useMap()
  useEffect(() => {
    const update = () => {
      const bounds = map.getBounds()
      onViewportChange({
        zoom: map.getZoom(),
        minLat: bounds.getSouth(),
        maxLat: bounds.getNorth(),
        minLng: bounds.getWest(),
        maxLng: bounds.getEast(),
      })
    }
    map.on('moveend zoomend', update)
    update()
    return () => map.off('moveend zoomend', update)
  }, [map, onViewportChange])
  return null
}

function CooperativeGestures({ onHint, onInteraction }) {
  const map = useMap()
  useEffect(() => attachCooperativeMapGestures(map, { onHint, onInteraction }), [map, onHint, onInteraction])
  return null
}

// Below this zoom, station markers don't render at all, at a city-wide
// view the basemap's own city/borough labels are what should carry the
// map, not hundreds of our train icons stacked on top of each other.
// They (and their name labels) fade in once you've zoomed to roughly
// town/neighbourhood scale, the same progressive reveal every serious map
// app uses.
const STATION_VISIBLE_ZOOM = 14

export default function MapPanel({
  layers,
  nearby,
  mapTheme = 'dark',
  onMapThemeChange = null,
  activeLines = [],
  highlightLines = [],
  route = null,
  liveLocation = null,
  liveLocationPending = false,
  liveLocationError = '',
  onLocateLiveLocation = null,
  onGetDirections = null,
  className = 'h-[420px] lg:h-[520px]',
}) {
  const mapRef = useRef(null)
  const [mapStations, setMapStations] = useState(() => isSupabaseConfigured ? [] : stations)
  const [mapViewport, setMapViewport] = useState(null)
  const [mapStationError, setMapStationError] = useState('')
  const [mapRatingError, setMapRatingError] = useState('')
  const [stationScores, setStationScores] = useState({})
  const [followMode, setFollowMode] = useState('off')
  const followRef = useRef('off')
  const startMessage = useRef(null)
  const [locationToast, setLocationToast] = useState('')
  const toastTimer = useRef(null)
  const [now, setNow] = useState(Date.now())
  const reliable = isReliableMapLocation(liveLocation, now) && !liveLocationError && !document.hidden
  const followSuspended = followMode !== 'following' || !reliable
  const showLocationToast = (message, duration = 2000) => {
    clearTimeout(toastTimer.current)
    setLocationToast(message)
    toastTimer.current = setTimeout(() => setLocationToast(''), duration)
  }
  useEffect(() => {
    const refresh = () => setNow(Date.now())
    const timer = setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      clearTimeout(toastTimer.current)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  useEffect(() => {
    if (reliable && followMode === 'following' && startMessage.current) {
      showLocationToast(startMessage.current)
      startMessage.current = null
    }
  }, [reliable, followMode])
  useEffect(() => {
    if (!liveLocationError) return
    showLocationToast('Location unavailable \u00b7 Check permissions')
    if (/denied|HTTPS|not available on this device/i.test(liveLocationError)) {
      followRef.current = 'off'
      setFollowMode('off')
      startMessage.current = null
    }
  }, [liveLocationError])
  const [gestureHint, setGestureHint] = useState(false)
  const [zoom, setZoom] = useState(16)
  const [reportContext, setReportContext] = useState(null)
  const [reportNotice, setReportNotice] = useState(null)
  const [mobileStation, setMobileStation] = useState(null)
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches)

  const handleViewportChange = useCallback((viewport) => setMapViewport(viewport), [])

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined
    if (!mapViewport || mapViewport.zoom < STATION_VISIBLE_ZOOM) {
      setMapStations([])
      setMapStationError('')
      return undefined
    }
    let active = true
    const timer = window.setTimeout(() => {
      setMapStationError('')
      getStationsInBounds(mapViewport).then((visibleStations) => {
        if (active) setMapStations(visibleStations)
      }).catch((error) => {
        console.error(error)
        if (active) setMapStationError('Station markers could not be refreshed. Pan or zoom to try again.')
      })
    }, 100)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [mapViewport])

  useEffect(() => {
    let active = true
    let refreshTimer
    const refreshScores = () => {
      window.clearTimeout(refreshTimer)
      refreshTimer = window.setTimeout(() => {
        getStationScores(mapStations.map((station) => station.id))
          .then((scores) => {
            if (!active) return
            setStationScores(scores)
            setMapRatingError('')
          })
          .catch((error) => {
            console.error('Could not refresh station map ratings:', error)
            if (active) setMapRatingError('Station ratings could not be refreshed.')
          })
      }, 100)
    }
    const unsubscribe = subscribeToStationScores(refreshScores)
    refreshScores()
    return () => {
      active = false
      window.clearTimeout(refreshTimer)
      unsubscribe()
    }
  }, [mapStations])
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)')
    const update = () => setIsMobile(media.matches)
    media.addEventListener?.('change', update)
    return () => media.removeEventListener?.('change', update)
  }, [])

  const stationIcons = useMemo(
    () => Object.fromEntries(mapStations.map((station) => [station.id, stationIcon(stationScores[station.id])])),
    [mapStations, stationScores]
  )

  useEffect(() => {
    if (!reportNotice) return undefined
    const timer = window.setTimeout(() => setReportNotice(null), 3200)
    return () => window.clearTimeout(timer)
  }, [reportNotice])

  const handleReportSubmitted = (report) => {
    setReportNotice({
      id: Date.now(),
      location: report.stationName || report.locationText || 'your location',
      message: report.status === 'RESOLVED' ? 'Report deselected' : 'Report submitted',
    })
  }

  const isOn = (list, label) => list.find((i) => i.label === label)?.enabled
  const visibleLines = highlightLines.length ? highlightLines : activeLines

  // Memoized on the actual coordinates, not recomputed as a fresh array
  // every render, RouteFit's effect depends on this array by reference, and
  // an unrelated re-render (toggling a layer, ticking station scores in)
  // would otherwise snap the map back to the route underneath the user's
  // own pan/zoom. Keyed on lat/lng rather than station id, "current
  // location" reuses the same id on every fix but a different position.
  const originKey = route?.originStation ? `${route.originStation.lat},${route.originStation.lng}` : null
  const destinationKey = route?.destinationStation ? `${route.destinationStation.lat},${route.destinationStation.lng}` : null
  const selectedOptionId = route?.selectedOption?.id
  const routeFitPoints = useMemo(() => {
    if (!route) return []
    const points = []
    if (route.originStation) points.push([route.originStation.lat, route.originStation.lng])
    if (route.destinationStation) points.push([route.destinationStation.lat, route.destinationStation.lng])
    for (const leg of route.selectedOption?.legs || []) {
      const match = stations.find((s) => s.name === leg.from || s.name === leg.to)
      if (match) points.push([match.lat, match.lng])
    }
    return points
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originKey, destinationKey, selectedOptionId])

  // One bounding box per transit leg, not one box for the whole journey.
  // A journey spanning a long distance (miles apart, like this one) was
  // producing a single huge box that swept in unrelated track from a
  // highlighted line, a short 2-stop Northern line hop was rendering as if
  // the entire nearby Northern line was part of the route. Scoping to each
  // leg's own two stations keeps the highlight to just the stretch that
  // leg actually covers.
  const legBoundsByLine = useMemo(() => {
    const map = {}
    for (const leg of route?.selectedOption?.legs || []) {
      if (!['tube', 'dlr', 'overground'].includes(leg.transitMode) || !leg.line) continue
      const points = [leg.from, leg.to]
        .map((name) => stations.find((s) => s.name === name))
        .filter(Boolean)
        .map((s) => [s.lat, s.lng])
      if (points.length === 0) continue
      const bounds = boundsFromPoints(points, 0.015)
      map[leg.line] = map[leg.line] ? [...map[leg.line], bounds] : [bounds]
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOptionId])

  const suspendFollow = useMemo(() => () => {
    if (followRef.current !== 'following') return
    followRef.current = 'paused'
    setFollowMode('paused')
    startMessage.current = null
    showLocationToast('Following paused \u00b7 Tap location to resume', 3000)
  }, [])
  const handleLocate = () => {
    if (followRef.current === 'following') {
      followRef.current = 'off'
      setFollowMode('off')
      startMessage.current = null
      showLocationToast('Live following off')
      return
    }
    startMessage.current = followRef.current === 'paused' ? 'Back to live location' : 'Following your location'
    followRef.current = 'following'
    setFollowMode('following')
    setNow(Date.now())
    onLocateLiveLocation?.()
  }

  return (
    <div className={`map-panel relative w-full ${className} overflow-hidden bg-slate-100`}>
      <MapContainer
        center={CENTER}
        zoom={16}
        zoomControl={false}
        scrollWheelZoom={false}
        rotate
        rotateControl={false}
        bearing={0}
        touchRotate
        shiftKeyRotate
        className="w-full h-full"
      >
        <MapBridge mapRef={mapRef} />
        <StationRatingLayout layoutVersion={stationScores} />
        <ZoomTracker onZoomChange={setZoom} />
        <StationViewportTracker onViewportChange={handleViewportChange} />
        <CooperativeGestures onHint={setGestureHint} onInteraction={suspendFollow} />
        
        <TileLayer
          key={mapTheme}
          url={MAP_THEMES[mapTheme].url}
          attribution={MAP_THEMES[mapTheme].attribution}
          maxZoom={20}
        />
        {/* Keep railway tiles above either opaque basemap, regardless of
            the order in which theme tiles are mounted or finish loading.
            Nest in tilePane so leaflet-rotate transforms both tile sources
            together; vector overlays and markers retain their higher panes. */}
        <Pane name="railway-overlay" pane="tilePane" style={{ zIndex: 250, pointerEvents: 'none' }}>
          <TileLayer
            url={RAILWAY_TILES}
            attribution='&copy; OpenRailwayMap &copy; OpenStreetMap contributors'
            maxZoom={20}
            opacity={0.9}
          />
        </Pane>

        {routeFitPoints.length > 0 && <RouteFit points={routeFitPoints} />}
        {route?.originStation && route?.destinationStation && (
          <Polyline
            positions={[
              [route.originStation.lat, route.originStation.lng],
              [route.destinationStation.lat, route.destinationStation.lng],
            ]}
            pathOptions={
              route.selectedOption
                ? { color: '#1d4ed8', weight: 4, opacity: 0.45 } // planned: understated guide line, real line segments render on top of this when they match
                : { color: '#2563eb', weight: 3, opacity: 0.8, dashArray: '2 10' } // still choosing: dashed preview
            }
          />
        )}
        {route?.originStation && (
          <Marker position={[route.originStation.lat, route.originStation.lng]} icon={endpointIcon('start')} />
        )}
        {route?.destinationStation && (
          <Marker position={[route.destinationStation.lat, route.destinationStation.lng]} icon={endpointIcon('end')} />
        )}

        <Suspense fallback={null}>
          <MapRailLines
            visibleLines={visibleLines}
            highlightLines={highlightLines}
            legBoundsByLine={legBoundsByLine}
            lines={lines}
          />
        </Suspense>

        {liveLocation && (
          <>
            <MapInteractionWatcher onUserDrag={suspendFollow} />
            <LiveFollow lat={liveLocation.lat} lng={liveLocation.lng} suspended={followSuspended} />
            <HeadingUp location={liveLocation} suspended={followSuspended} />
            <LiveDirectionMarker location={liveLocation} stale={!reliable} />
          </>
        )}

        {zoom >= STATION_VISIBLE_ZOOM &&
          mapStations.map((s) => (
            <Marker key={s.id} position={[s.lat, s.lng]} icon={stationIcons[s.id]} eventHandlers={isMobile ? { click: () => setMobileStation(s) } : undefined}>
              <Tooltip
                direction="top"
                permanent
                offset={[0, -24]}
                className="!bg-transparent !border-0 !shadow-none !text-[11px] !font-semibold !text-slate-800 !whitespace-nowrap"
                style={{ textShadow: '0 0 3px white, 0 0 3px white, 0 1px 2px white' }}
              >
                {s.name}
              </Tooltip>
              {!isMobile && <Popup minWidth={260} maxWidth={440} className="station-popup">
                <StationPopup
                  stationId={s.id}
                  stationName={s.name}
                  stationLines={s.lines}
                  onGetDirections={onGetDirections}
                />
              </Popup>}
            </Marker>
          ))}

        {/* Disruption markers removed for now, scatterMarkers below is
            hardcoded demo data with made-up locations, not real incidents.
            Wiring in real disruptions is realistic though: TfL's Line
            Status API (free, no key needed) returns current line-level
            status/severity, and combined with each line's stations you
            could plot real markers the same way this block did. National
            Rail doesn't have an equivalent free real-time incident feed,
            Rail Data Marketplace has service-alert data but it's a
            different integration than the journey planner's TransportAPI. */}

        {isOn(layers, 'Housebuddy') &&
          housingPins.map((p) => <Marker key={p.id} position={[p.lat, p.lng]} icon={priceIcon(p.price)} />)}

        {isOn(layers, 'Station Retail') &&
          coffeePins.map((p) => (
            <Marker key={p.id} position={[p.lat, p.lng]} icon={ratingIcon(p.rating)}>
              <Popup>
                <div className="text-sm">
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  <p className="text-amber-500 text-xs mb-1">★★★★☆ {p.rating}</p>
                  <p className="text-xs text-slate-500">Coffee Shop · <span className={p.status === 'Open' ? 'text-emerald-600' : 'text-red-600'}>{p.status}</span></p>
                  <p className="text-xs text-slate-400 mt-1">{p.address}</p>
                </div>
              </Popup>
            </Marker>
          ))}

        {isOn(layers, 'Live Events') && (
          <Marker position={[liveEventPin.lat, liveEventPin.lng]} icon={badgeIcon('music', '#9333ea', 34)}>
            <Popup>
              <div className="text-sm">
                <p className="font-semibold text-slate-900 mb-1">LIVE EVENT</p>
                <p className="text-slate-700">{liveEventPin.name}</p>
                <p className="text-xs text-slate-500">{liveEventPin.location}</p>
                <p className="text-xs text-slate-400">{liveEventPin.date}</p>
              </div>
            </Popup>
          </Marker>
        )}

        {isOn(nearby, 'Hotels') &&
          hotelPins.map((p, i) => <Marker key={i} position={[p.lat, p.lng]} icon={badgeIcon('building', '#16a34a')} />)}

        {isOn(nearby, 'Cycle Parking') &&
          cycleParkingPins.map((p, i) => <Marker key={i} position={[p.lat, p.lng]} icon={badgeIcon('bike', '#db2777')} />)}
      </MapContainer>

      {reportNotice && (
        <div className="pointer-events-none absolute top-3 left-3 right-16 z-[1050] flex justify-center report-banner-in">
          <div className="flex max-w-[360px] items-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-lg ring-1 ring-slate-200/80">
            <CheckCircle2 size={17} className="shrink-0 text-emerald-600" />
            <span role="status" className="min-w-0 break-words">{reportNotice.message}</span>
          </div>
        </div>
      )}
      {(mapStationError || mapRatingError) && (
        <div role="alert" className="absolute left-3 right-16 top-16 z-[1050] rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 shadow ring-1 ring-amber-200">
          {[mapStationError, mapRatingError].filter(Boolean).join(' ')}
        </div>
      )}

      <div role="status" aria-live="polite" aria-atomic="true" className="map-gesture-hint pointer-events-none absolute bottom-8 left-3 right-[76px] z-[1000] flex justify-center">
        {gestureHint && <p className="max-w-56 rounded-lg bg-slate-900/90 px-3 py-2 text-center text-xs text-white shadow-sm">Use two fingers to move the map. One finger scrolls the page.</p>}
      </div>

      <div className="map-controls absolute right-3 top-3 z-[1000] flex flex-col gap-2" role="group" aria-label="Map controls">
        <button type="button" aria-label="Seen Something?" onClick={() => setReportContext({ station: null })} className="w-12 h-12 bg-yellow-400 hover:bg-yellow-300 shadow-sm rounded-xl flex items-center justify-center text-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2">
          <Flag size={22} />
        </button>
        <button
          type="button"
          aria-label={followMode === 'following' ? 'Turn live following off' : 'Follow my location'}
          aria-pressed={followMode === 'following' && reliable}
          aria-busy={liveLocationPending}
          title={liveLocationError ? 'Retry locating me' : 'Locate me'}
          onClick={handleLocate}
          className={`w-12 h-12 ${followMode === 'following' && reliable ? 'bg-yellow-400 hover:bg-yellow-300' : 'bg-white'} text-brand-ink shadow-sm rounded-xl flex items-center justify-center disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-2`}
        >
          <LocateFixed size={22} />
        </button>
        <div role="group" aria-label="Map zoom" className="overflow-hidden rounded-xl bg-white shadow-sm divide-y divide-slate-200">
        <button
          type="button"
          aria-label="Zoom in"
          disabled={zoom >= (mapRef.current?.getMaxZoom() ?? 20)}
          onClick={() => { suspendFollow(); mapRef.current?.zoomIn() }}
          className="w-12 h-11 bg-white text-brand-ink flex items-center justify-center active:bg-slate-50 disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <Plus size={22} />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          disabled={zoom <= (mapRef.current?.getMinZoom() ?? 0)}
          onClick={() => { suspendFollow(); mapRef.current?.zoomOut() }}
          className="w-12 h-11 bg-white text-brand-ink flex items-center justify-center active:bg-slate-50 disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <Minus size={22} />
        </button>
        </div>
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="map-location-toast">
        {locationToast && <span key={locationToast} style={{ animationDuration: locationToast.startsWith('Following paused') ? '3s' : '2s' }}>{locationToast}</span>}
      </div>

      {/* <div className="hidden sm:block absolute bottom-24 left-3 z-[1000] bg-white shadow-sm rounded-xl px-4 py-3 text-xs text-slate-600">
        <p className="font-bold tracking-widest text-[10px] text-slate-400 mb-2">LEGEND</p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-600" /> Delay</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-500" /> Crowding</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-violet-600" /> Report</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" /> On time</span>
        </div>
      </div> */}

      {reportContext && (
        <ReportIssueModal
          initialStation={reportContext.station}
          onClose={() => setReportContext(null)}
          onReportSubmitted={handleReportSubmitted}
        />
      )}
      {isMobile && mobileStation && (
        <StationPopup
          stationId={mobileStation.id}
          stationName={mobileStation.name}
          stationLines={mobileStation.lines}
          mobile
          onClose={() => setMobileStation(null)}
        />
      )}
    </div>
  )
}
