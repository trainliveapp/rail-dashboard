export const STATION_RATING_BADGE_GAP = 8

const placements = ['right', 'left', 'above', 'below']

export function ratingBadgeRect(markerRect, badgeSize, placement, gap = STATION_RATING_BADGE_GAP) {
  const { left, top, right, bottom } = markerRect
  const { width, height } = badgeSize
  let badgeLeft
  let badgeTop

  if (placement === 'right') {
    badgeLeft = right + gap
    badgeTop = (top + bottom - height) / 2
  } else if (placement === 'left') {
    badgeLeft = left - gap - width
    badgeTop = (top + bottom - height) / 2
  } else if (placement === 'above') {
    badgeLeft = (left + right - width) / 2
    badgeTop = top - gap - height
  } else if (placement === 'below') {
    badgeLeft = (left + right - width) / 2
    badgeTop = bottom + gap
  } else {
    return null
  }

  return {
    left: badgeLeft,
    top: badgeTop,
    right: badgeLeft + width,
    bottom: badgeTop + height,
  }
}

function intersects(a, b, clearance) {
  return a.left < b.right + clearance &&
    a.right > b.left - clearance &&
    a.top < b.bottom + clearance &&
    a.bottom > b.top - clearance
}

export function chooseRatingBadgePlacement({
  markerRect,
  badgeSize,
  viewportRect,
  obstacles = [],
  reserved = [],
  gap = STATION_RATING_BADGE_GAP,
  edgePadding = 4,
  collisionClearance = 1,
}) {
  for (const placement of placements) {
    const rect = ratingBadgeRect(markerRect, badgeSize, placement, gap)
    if (
      rect.left < viewportRect.left + edgePadding ||
      rect.top < viewportRect.top + edgePadding ||
      rect.right > viewportRect.right - edgePadding ||
      rect.bottom > viewportRect.bottom - edgePadding
    ) continue
    if ([...obstacles, ...reserved].some((obstacle) => intersects(rect, obstacle, collisionClearance))) continue
    return { placement, rect }
  }
  return null
}
