import assert from 'node:assert/strict'
import test from 'node:test'
import { canUndoReport, getIconSubmission, readReportSubmission, reportCooldownRemaining, REPORT_COOLDOWN_MS, saveReportSubmission } from '../src/lib/reportCooldown.js'

test('undo keeps the original cooldown, including after reopening', () => {
  const storage = new Map()
  const reporterId = 'reporter-1'
  globalThis.window = {
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    dispatchEvent() {},
  }
  try {
    const now = Date.now()
    const state = { report: { id: 'report', stationName: 'Victoria', category: 'delays' }, nextAllowedAt: now + REPORT_COOLDOWN_MS, undone: false }
    saveReportSubmission(state, reporterId)
    assert.equal(reportCooldownRemaining(getIconSubmission(readReportSubmission(reporterId), 'Victoria', 'delays'), now), REPORT_COOLDOWN_MS)
    assert.equal(canUndoReport(readReportSubmission(reporterId), 'Victoria', 'delays', now), true)
    assert.equal(canUndoReport(state, 'Euston', 'delays', now), false)
    assert.equal(canUndoReport(state, 'Victoria', 'police', now), false)
    saveReportSubmission({ ...state, undone: true }, reporterId)
    assert.equal(canUndoReport(readReportSubmission(reporterId), 'Victoria', 'delays', now), false)
    assert.equal(
      reportCooldownRemaining(getIconSubmission(readReportSubmission(reporterId), 'Victoria', 'delays'), now + 60000),
      REPORT_COOLDOWN_MS - 60000
    )
    const corrected = { ...state, report: { id: 'corrected', stationName: 'Victoria', category: 'police' } }
    saveReportSubmission([{ ...state, undone: true }, corrected], reporterId)
    assert.equal(canUndoReport(readReportSubmission(reporterId), 'Victoria', 'police', now), true)
    assert.equal(canUndoReport(readReportSubmission(reporterId), 'Victoria', 'delays', now), false)
    assert.equal(canUndoReport(readReportSubmission(reporterId), 'Euston', 'police', now), false)
    // Restoring one icon keeps the other icon's selection.
    saveReportSubmission([state, corrected], reporterId)
    assert.equal(canUndoReport(readReportSubmission(reporterId), 'Victoria', 'delays', now), true)
    assert.equal(canUndoReport(readReportSubmission(reporterId), 'Victoria', 'police', now), true)
    assert.equal(reportCooldownRemaining(state, now + REPORT_COOLDOWN_MS), 0)
    assert.equal(canUndoReport(state, 'Victoria', 'delays', now + REPORT_COOLDOWN_MS), false)
  } finally { delete globalThis.window }
})

test('blocked browser storage retains cooldown and undo state in memory', () => {
  const reporterId = 'reporter-1'
  globalThis.window = {
    localStorage: { getItem() { throw Error('Blocked') }, setItem() { throw Error('Blocked') } },
    dispatchEvent() {},
  }
  try {
    saveReportSubmission({ nextAllowedAt: Date.now() + REPORT_COOLDOWN_MS, undone: true }, reporterId)
    assert.ok(reportCooldownRemaining(readReportSubmission(reporterId)[0]) > 0)
    assert.equal(readReportSubmission(reporterId)[0].undone, true)
  } finally { delete globalThis.window }
})
