import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canUndoReport,
  clearReportRequestId,
  getIconSubmission,
  getOrCreateReportRequestId,
  readReportSubmission,
  reportCooldownRemaining,
  reportSubmissionStorageKey,
  REPORT_COOLDOWN_MS,
  saveReportSubmission,
} from '../src/lib/reportCooldown.js'

function installStorage() {
  const storage = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    dispatchEvent() {},
  }
  return storage
}

test('selection expires at five minutes without changing the saved report', () => {
  installStorage()
  const reporterId = 'reporter-expiry'
  try {
    const now = Date.now()
    const state = {
      stationId: 'victoria',
      report: { id: 'report-1', stationName: 'Victoria', category: 'delays', status: 'ACTIVE', createdAt: new Date(now).toISOString() },
      expiresAt: now + REPORT_COOLDOWN_MS,
      undone: false,
    }
    saveReportSubmission(state, reporterId)

    const reopened = readReportSubmission(reporterId)
    assert.equal(reportCooldownRemaining(getIconSubmission(reopened, 'victoria', 'Victoria', 'delays'), now + 4 * 60_000 + 59_000), 1_000)
    assert.equal(canUndoReport(reopened, 'victoria', 'Victoria', 'delays', now + 4 * 60_000 + 59_000), true)
    assert.equal(canUndoReport(reopened, 'victoria', 'Victoria', 'delays', now + REPORT_COOLDOWN_MS), false)
    assert.equal(readReportSubmission(reporterId)[0].report.id, 'report-1')
    assert.equal(reportCooldownRemaining(readReportSubmission(reporterId)[0], now + REPORT_COOLDOWN_MS), 0)
  } finally { delete globalThis.window }
})

test('cooldowns are isolated by reporter, canonical station and category', () => {
  installStorage()
  const reporterId = 'reporter-isolation'
  try {
    const now = Date.now()
    const state = [
      { stationId: 'victoria', report: { id: 'v-delays', stationName: 'Victoria', category: 'delays' }, expiresAt: now + REPORT_COOLDOWN_MS, undone: false },
      { stationId: 'victoria', report: { id: 'v-police', stationName: 'Victoria', category: 'police' }, expiresAt: now + REPORT_COOLDOWN_MS, undone: false },
      { stationId: 'euston', report: { id: 'e-delays', stationName: 'Euston', category: 'delays' }, expiresAt: now + REPORT_COOLDOWN_MS, undone: false },
    ]
    saveReportSubmission(state, reporterId)
    assert.equal(getIconSubmission(readReportSubmission(reporterId), 'victoria', 'Victoria', 'police')?.report.id, 'v-police')
    assert.equal(canUndoReport(state, 'victoria', 'Victoria', 'delays', now), true)
    assert.equal(canUndoReport(state, 'victoria', 'Victoria', 'safety', now), false)
    assert.equal(canUndoReport(state, 'euston', 'Euston', 'delays', now), true)
    assert.deepEqual(readReportSubmission('different-reporter'), [])
  } finally { delete globalThis.window }
})

test('report request IDs survive retries and are independent per tuple', () => {
  const storage = installStorage()
  try {
    const original = getOrCreateReportRequestId('reporter-requests', 'victoria', 'delays')
    assert.equal(getOrCreateReportRequestId('reporter-requests', 'victoria', 'delays'), original)
    assert.notEqual(getOrCreateReportRequestId('reporter-requests', 'victoria', 'police'), original)
    assert.notEqual(getOrCreateReportRequestId('reporter-requests', 'euston', 'delays'), original)
    assert.notEqual(getOrCreateReportRequestId('different-reporter', 'victoria', 'delays'), original)
    const requestKey = [...storage.keys()].find((key) => key.includes(':request:reporter-requests:victoria:delays'))
    storage.delete(requestKey)
    assert.notEqual(getOrCreateReportRequestId('reporter-requests', 'victoria', 'delays'), original)
    clearReportRequestId('reporter-requests', 'victoria', 'delays')
    assert.ok(getOrCreateReportRequestId('reporter-requests', 'victoria', 'delays'))
  } finally { delete globalThis.window }
})

test('legacy thirty-minute cache deadlines are shortened from the report timestamp', () => {
  const storage = installStorage()
  const reporterId = 'reporter-legacy'
  try {
    const now = Date.now()
    storage.set(reportSubmissionStorageKey(reporterId), JSON.stringify({
      report: { id: 'legacy-report', stationName: 'Victoria', category: 'delays', createdAt: new Date(now).toISOString() },
      nextAllowedAt: now + 30 * 60_000,
      undone: false,
    }))
    const [submission] = readReportSubmission(reporterId)
    assert.equal(submission.expiresAt, now + REPORT_COOLDOWN_MS)
    assert.equal(canUndoReport([submission], 'legacy-station', 'Victoria', 'delays', now), true)
  } finally { delete globalThis.window }
})

test('blocked browser storage retains cooldown and request state in memory', () => {
  globalThis.window = {
    localStorage: {
      getItem() { throw Error('Blocked') },
      setItem() { throw Error('Blocked') },
      removeItem() { throw Error('Blocked') },
    },
    dispatchEvent() {},
  }
  try {
    const reporterId = 'reporter-blocked'
    const requestId = getOrCreateReportRequestId(reporterId, 'victoria', 'delays')
    assert.equal(getOrCreateReportRequestId(reporterId, 'victoria', 'delays'), requestId)
    saveReportSubmission({ stationId: 'victoria', expiresAt: Date.now() + REPORT_COOLDOWN_MS, undone: true }, reporterId)
    assert.ok(reportCooldownRemaining(readReportSubmission(reporterId)[0]) > 0)
    assert.equal(readReportSubmission(reporterId)[0].undone, true)
  } finally { delete globalThis.window }
})
