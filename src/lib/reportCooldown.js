export const REPORT_COOLDOWN_MS = 5 * 60 * 1000
const storageKey = 'rail-dashboard-report-submission'
const cached = new Map()

export function reportSubmissionStorageKey(reporterId) {
  return `${storageKey}:${reporterId}`
}

export function readReportSubmission(reporterId) {
  if (!reporterId) return []
  try {
    const stored = JSON.parse(window.localStorage.getItem(reportSubmissionStorageKey(reporterId)) || 'null')
    cached.set(reporterId, stored)
  } catch { /* Keep the in-memory state when storage is blocked. */ }
  const state = cached.get(reporterId)
  // Accept the single-report cache from older app versions.
  return Array.isArray(state) ? state : state ? [state] : []
}

export function saveReportSubmission(state, reporterId) {
  if (!reporterId) throw new Error('A reporter identity is required to cache report cooldowns.')
  const normalized = Array.isArray(state) ? state : state ? [state] : []
  cached.set(reporterId, normalized)
  try {
    window.localStorage.setItem(reportSubmissionStorageKey(reporterId), JSON.stringify(normalized))
  } catch { /* Use memory; the server remains authoritative. */ }
  window.dispatchEvent(new Event('report-submission-changed'))
}

export function reportCooldownRemaining(state, now = Date.now()) {
  return Math.max(0, (Number(state?.nextAllowedAt) || 0) - now)
}

export function canUndoReport(state, stationName, category, now = Date.now()) {
  const submission = getIconSubmission(state, stationName, category)
  return reportCooldownRemaining(submission, now) > 0 && !submission.undone &&
    ['ACTIVE', 'CONFIRMED'].includes(submission.report?.status || 'ACTIVE')
}

export function getIconSubmission(state, stationName, category) {
  const entries = Array.isArray(state) ? state : state ? [state] : []
  return entries.find((entry) => entry.report?.stationName === stationName && entry.report?.category === category)
}
