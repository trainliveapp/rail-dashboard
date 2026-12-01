export const REPORT_COOLDOWN_MS = 5 * 60 * 1000
const storageKey = 'rail-dashboard-report-submission'
const cached = new Map()
const cachedRequestIds = new Map()
const storageFallbackRequestIds = new Set()

export function reportSubmissionStorageKey(reporterId) {
  return `${storageKey}:${reporterId}`
}

function reportRequestStorageKey(reporterId, stationId, category) {
  return `${storageKey}:request:${encodeURIComponent(reporterId)}:${encodeURIComponent(stationId)}:${encodeURIComponent(category)}`
}

function normalizeSubmission(entry) {
  if (!entry || typeof entry !== 'object') return null
  let expiresAt = Number(entry.expiresAt ?? entry.nextAllowedAt) || 0
  if (entry.expiresAt == null && entry.nextAllowedAt != null) {
    const reportCreatedAt = Date.parse(entry.report?.createdAt || '')
    if (Number.isFinite(reportCreatedAt)) {
      expiresAt = Math.min(expiresAt, reportCreatedAt + REPORT_COOLDOWN_MS)
    }
  }
  return {
    ...entry,
    stationId: entry.stationId || entry.report?.stationId || null,
    expiresAt,
  }
}

export function readReportSubmission(reporterId) {
  if (!reporterId) return []
  try {
    const stored = JSON.parse(window.localStorage.getItem(reportSubmissionStorageKey(reporterId)) || 'null')
    cached.set(reporterId, stored)
  } catch { /* Keep the in-memory state when storage is blocked. */ }
  const state = cached.get(reporterId)
  // Accept the single-report cache from older app versions.
  return (Array.isArray(state) ? state : state ? [state] : [])
    .map(normalizeSubmission)
    .filter(Boolean)
}

export function saveReportSubmission(state, reporterId) {
  if (!reporterId) throw new Error('A reporter identity is required to cache report cooldowns.')
  const normalized = (Array.isArray(state) ? state : state ? [state] : [])
    .map(normalizeSubmission)
    .filter(Boolean)
  cached.set(reporterId, normalized)
  try {
    window.localStorage.setItem(reportSubmissionStorageKey(reporterId), JSON.stringify(normalized))
  } catch { /* Use memory; the server remains authoritative. */ }
  window.dispatchEvent(new Event('report-submission-changed'))
}

export function getOrCreateReportRequestId(reporterId, stationId, category) {
  if (!reporterId || !stationId || !category) {
    throw new Error('A reporter, canonical station and category are required for report idempotency.')
  }
  const key = reportRequestStorageKey(reporterId, stationId, category)
  let requestId
  let storageAvailable = true
  try { requestId = window.localStorage.getItem(key) }
  catch { storageAvailable = false }
  if (!storageAvailable || storageFallbackRequestIds.has(key)) {
    requestId ||= cachedRequestIds.get(key)
  }
  if (!/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(requestId || '')) {
    requestId = crypto.randomUUID()
    cachedRequestIds.set(key, requestId)
    try {
      window.localStorage.setItem(key, requestId)
      storageFallbackRequestIds.delete(key)
    } catch {
      storageFallbackRequestIds.add(key)
    }
  } else {
    cachedRequestIds.set(key, requestId)
  }
  return requestId
}

export function clearReportRequestId(reporterId, stationId, category) {
  if (!reporterId || !stationId || !category) return
  const key = reportRequestStorageKey(reporterId, stationId, category)
  cachedRequestIds.delete(key)
  storageFallbackRequestIds.delete(key)
  try { window.localStorage.removeItem(key) } catch { /* Ignore blocked storage after a confirmed response. */ }
}

export function reportCooldownRemaining(state, now = Date.now()) {
  return Math.max(0, (Number(state?.expiresAt ?? state?.nextAllowedAt) || 0) - now)
}

export function canUndoReport(state, stationId, stationName, category, now = Date.now()) {
  const submission = getIconSubmission(state, stationId, stationName, category)
  return reportCooldownRemaining(submission, now) > 0 && !submission.undone &&
    ['ACTIVE', 'CONFIRMED'].includes(submission.report?.status || 'ACTIVE')
}

export function getIconSubmission(state, stationId, stationName, category) {
  const entries = Array.isArray(state) ? state : state ? [state] : []
  return entries.find((entry) =>
    entry.stationId === stationId && entry.report?.category === category
  ) || entries.find((entry) =>
    !entry.stationId && entry.report?.stationName === stationName && entry.report?.category === category
  )
}
