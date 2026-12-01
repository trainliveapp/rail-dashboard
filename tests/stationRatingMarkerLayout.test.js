import assert from 'node:assert/strict'
import test from 'node:test'
import {
  chooseRatingBadgePlacement,
  ratingBadgeRect,
  STATION_RATING_BADGE_GAP,
} from '../src/lib/stationRatingMarkerLayout.js'

const marker = { left: 100, top: 100, right: 118, bottom: 118 }
const badge = { width: 42, height: 18 }
const viewport = { left: 0, top: 0, right: 320, bottom: 240 }

test('rating positions use an eight-pixel gap around the station icon', () => {
  assert.equal(STATION_RATING_BADGE_GAP, 8)
  assert.deepEqual(ratingBadgeRect(marker, badge, 'right'), {
    left: 126, top: 100, right: 168, bottom: 118,
  })
  assert.deepEqual(ratingBadgeRect(marker, badge, 'left'), {
    left: 50, top: 100, right: 92, bottom: 118,
  })
  assert.deepEqual(ratingBadgeRect(marker, badge, 'above'), {
    left: 88, top: 74, right: 130, bottom: 92,
  })
  assert.deepEqual(ratingBadgeRect(marker, badge, 'below'), {
    left: 88, top: 126, right: 130, bottom: 144,
  })
})

test('placement switches away from collisions and stays within the map viewport', () => {
  const placement = chooseRatingBadgePlacement({
    markerRect: marker,
    badgeSize: badge,
    viewportRect: viewport,
    obstacles: [{ left: 125, top: 95, right: 180, bottom: 125 }],
  })
  assert.equal(placement.placement, 'left')
  assert.equal(placement.rect.right, marker.left - STATION_RATING_BADGE_GAP)
})

test('edge markers choose a side that fits and hide only when all positions are blocked', () => {
  const edgeMarker = { left: 290, top: 100, right: 308, bottom: 118 }
  const atEdge = chooseRatingBadgePlacement({
    markerRect: edgeMarker,
    badgeSize: badge,
    viewportRect: viewport,
  })
  assert.equal(atEdge.placement, 'left')

  const blocked = chooseRatingBadgePlacement({
    markerRect: marker,
    badgeSize: badge,
    viewportRect: viewport,
    obstacles: [
      { left: 120, top: 90, right: 180, bottom: 130 },
      { left: 40, top: 90, right: 98, bottom: 130 },
      { left: 80, top: 65, right: 140, bottom: 95 },
      { left: 80, top: 120, right: 140, bottom: 150 },
    ],
  })
  assert.equal(blocked, null)
})
