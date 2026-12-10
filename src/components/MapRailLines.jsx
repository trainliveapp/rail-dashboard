import { Polyline } from 'react-leaflet'
import { tubeLineGeometry } from '../data/tubeLineGeometry'

function segmentInBounds(segment, bounds) {
  return segment.some(
    ([lat, lng]) => lat >= bounds.minLat && lat <= bounds.maxLat && lng >= bounds.minLng && lng <= bounds.maxLng
  )
}

export default function MapRailLines({ visibleLines, highlightLines, legBoundsByLine, lines }) {
  return Object.entries(tubeLineGeometry)
    .filter(([name]) => visibleLines.includes(name))
    .map(([name, segments]) => {
      const isJourneyLine = highlightLines.includes(name)
      // Avoid an unstyled black line if the API and local line names differ.
      const color = lines.find((line) => line.name === name)?.color || '#64748b'
      let segmentsToRender = segments
      if (isJourneyLine) {
        const boundsList = legBoundsByLine[name]
        // Without resolved leg stations, don't highlight the entire line.
        segmentsToRender = boundsList
          ? segments.filter((segment) => boundsList.some((bounds) => segmentInBounds(segment, bounds)))
          : []
      }
      return segmentsToRender.map((positions, index) => (
        <Polyline
          key={`${name}-${index}`}
          positions={positions}
          pathOptions={{
            color,
            weight: isJourneyLine ? 7 : 4,
            opacity: 1,
          }}
        />
      ))
    })
}
