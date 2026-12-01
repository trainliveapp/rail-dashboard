import { supabase, isSupabaseConfigured } from './supabaseClient'
import { getReportInteraction, rememberReportInteraction } from './reportInteractions'
import { ensureSupabaseSession } from './chatIdentity'
import {
  clearReportRequestId,
  getOrCreateReportRequestId,
  readReportSubmission,
  saveReportSubmission,
} from './reportCooldown'

export const UPDATE_VISIBILITY_WINDOW_MS = 24 * 60 * 60 * 1000

function activeSinceIso() {
  return new Date(Date.now() - UPDATE_VISIBILITY_WINDOW_MS).toISOString()
}

// Real data layer for the report + live update feed shown in
// JourneyResults, backed by the station_updates table. Run the migration in
// supabase/migrations before enabling station reporting in production.

function isMissingStationUpdatesTable(error) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function toneToColor(tone) {
  if (tone === 'rose') return '#ca8a04'
  if (tone === 'amber') return '#b45309'
  return '#1d4ed8'
}

function minutesAgo(isoString) {
  const diffMs = Date.now() - new Date(isoString).getTime()
  return Math.max(0, Math.round(diffMs / 60000))
}

function mapRow(row) {
  return {
    id: row.id,
    authorId: row.author_id,
    stationName: row.station_name,
    kind: row.kind,
    category: row.category,
    label: row.label,
    tone: row.tone,
    color: toneToColor(row.tone),
    description: row.message,
    whereOn: row.where_on,
    locationText: row.location_text,
    initial: (row.author_initial || '?').toUpperCase(),
    confirms: row.confirms,
    status: row.status || 'ACTIVE',
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    minutesAgo: minutesAgo(row.created_at),
  }
}

// Everything currently posted for the stations a journey option passes
// through, newest first. Called once when a journey is selected.
export async function getStationUpdates(stationNames, { all = false } = {}) {
  if (!stationNames.length) return []
  if (!isSupabaseConfigured) throw new Error('Station reporting is currently unavailable.')

  const rows = []
  const pageSize = all ? 500 : 20
  let offset = 0
  while (true) {
    const { data, error } = await supabase
      .from('station_updates')
      .select('*')
      .in('station_name', stationNames)
      .gte('created_at', activeSinceIso())
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + pageSize - 1)

    if (error) throw error
    rows.push(...data)
    if (!all || data.length < pageSize) break
    offset += pageSize
  }
  return rows.map(mapRow).filter((row) => new Date(row.createdAt).getTime() >= Date.now() - UPDATE_VISIBILITY_WINDOW_MS && (row.kind === 'chat' || ['ACTIVE', 'CONFIRMED'].includes(row.status)))
}

// Keeps the feed live: any row inserted for one of these stations while the
// journey is open arrives here immediately via Supabase Realtime, no
// refresh or re-fetch needed. Call the returned function on unmount (or
// whenever the station list changes) to close the subscription.
export function subscribeToStationUpdates(stationNames, onInsert, onReconnect) {
  if (!stationNames.length) return () => {}
  const stationSet = new Set(stationNames)
  const onLocalReport = (event) => { if (stationSet.has(event.detail.stationName)) onInsert(event.detail) }
  window.addEventListener('station-report-saved', onLocalReport)

  const channel = supabase
    .channel(`station-updates-${crypto.randomUUID()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'station_updates' },
      (payload) => {
        if (stationSet.has(payload.new?.station_name)) {
          onInsert(mapRow(payload.new))
        }
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') onReconnect?.()
    })

  return () => {
    window.removeEventListener('station-report-saved', onLocalReport)
    supabase.removeChannel(channel)
  }
}

// Used by ReportIssueModal. stationName is the resolved station from the
// picker if the person chose one, locationText is whatever they typed or
// "near <lat>,<lng>" if they used their current position and it didn't
// resolve to a known station, either can be null but not both.
const pendingReportMutations = new Set()
let reportMutationRevision = 0

function saveSubmissionState(data, reporterId, fallbackStationId) {
  const expiresAt = Date.parse(data?.next_allowed_at || '')
  const stationId = data?.station_id || fallbackStationId
  if (!data?.report?.id || !Number.isFinite(expiresAt) || !stationId) {
    throw new Error('The server returned an incomplete report cooldown.')
  }
  const state = {
    report: mapRow(data.report),
    stationId,
    expiresAt,
    undone: data.undone,
  }
  const previous = readReportSubmission(reporterId)
  saveReportSubmission(state ? [state, ...previous.filter((entry) =>
    (entry.stationId !== state.stationId || entry.report?.category !== state.report?.category) &&
    !(entry.stationId == null && entry.report?.stationName === state.report.stationName && entry.report?.category === state.report.category)
  )] : previous, reporterId)
  return state
}

export async function refreshReportSubmission(captchaToken = '') {
  if (!isSupabaseConfigured) throw new Error('Station reporting is currently unavailable.')
  const revision = reportMutationRevision
  const { user } = await ensureSupabaseSession(supabase, captchaToken)
  const { data, error } = await supabase.rpc('get_station_report_submission', { p_guest_token: null })
  if (error) throw error
  // A refresh started before a tap must not overwrite that tap's state.
  if (pendingReportMutations.size === 0 && revision === reportMutationRevision) {
    const states = (Array.isArray(data) ? data : data ? [data] : []).map((entry) => ({
      report: entry.report ? mapRow(entry.report) : null,
      stationId: entry.station_id || null,
      expiresAt: new Date(entry.next_allowed_at).getTime(),
      undone: entry.undone,
    }))
    saveReportSubmission(states, user.id)
    return { reporterId: user.id, states }
  }
  return null
}

export async function postReport(payload, captchaToken = '') {
  if (!isSupabaseConfigured) throw new Error('Station reporting is currently unavailable.')
  if (!payload.stationId) throw new Error('Choose a canonical station before reporting.')
  const { user } = await ensureSupabaseSession(supabase, captchaToken)
  const pendingKey = `submit:${user.id}:${payload.stationId}:${payload.category}`
  if (pendingReportMutations.has(pendingKey)) throw new Error('This report is being saved. Please wait.')
  pendingReportMutations.add(pendingKey)
  reportMutationRevision += 1
  try { return await submitReport(payload, captchaToken, user) }
  finally {
    pendingReportMutations.delete(pendingKey)
    reportMutationRevision += 1
  }
}

async function submitReport({ stationId, stationName, locationText, category, label, tone, message, whereOn, scope = 'station_wide', affectedLineIds = [] }, captchaToken, user) {
  if (!stationName && !locationText) throw new Error('Add a location for this report.')
  const requestId = getOrCreateReportRequestId(user.id, stationId, category)

  const { data, error } = await supabase.rpc('submit_station_report', {
    p_guest_token: null,
    p_report: {
      station_id: stationId,
      client_request_id: requestId,
      station_name: stationName,
      category,
      label,
      tone,
      message,
      where_on: whereOn,
      location_text: locationText || null,
      scope,
      affected_line_ids: affectedLineIds,
    },
  })

  if (error) {
    if (isMissingStationUpdatesTable(error) || error.code === 'PGRST202' || error.code === '42883') {
      throw new Error('Station reporting is not configured yet. Run the station reporting migration in Supabase.')
    }
    throw error
  }
  const state = saveSubmissionState(data, user.id, stationId)
  const report = state?.report
  if (!report) throw new Error('The server could not return the saved report.')
  clearReportRequestId(user.id, stationId, category)
  rememberReportInteraction(report.id, 'submitted', user?.id)
  window.dispatchEvent(new CustomEvent('station-report-saved', { detail: report }))
  return report
}

export async function undoReport(reportId, captchaToken = '') {
  if (!reportId) throw new Error('Choose a reported issue to deselect.')
  const { user } = await ensureSupabaseSession(supabase, captchaToken)
  const pendingKey = `undo:${user.id}:${reportId}`
  if (pendingReportMutations.has(pendingKey)) throw new Error('This report is being updated. Please wait.')
  pendingReportMutations.add(pendingKey)
  reportMutationRevision += 1
  try {
    const { data, error } = await supabase.rpc('undo_station_report', { p_guest_token: null, p_report_id: reportId })
    if (error) throw error
    const { report } = saveSubmissionState(data, user.id)
    window.dispatchEvent(new CustomEvent('station-report-saved', { detail: report }))
    return report
  } finally {
    pendingReportMutations.delete(pendingKey)
    reportMutationRevision += 1
  }
}

// Used by a chat-style composer at a station, short freeform updates for
// other riders, the "live chat" feature. Kept separate from postReport
// since a chat message has no category/severity, just station + text.
export async function postChatMessage({ stationName, message }) {
  const { data: sessionData } = await supabase.auth.getSession()
  const user = sessionData.session?.user
  if (!stationName || !message?.trim()) throw new Error('Choose a station and enter a message.')

  const { error } = await supabase.from('station_updates').insert({
    station_name: stationName,
    kind: 'chat',
    message: message.trim(),
    tone: 'blue',
    author_id: user?.id || null,
    author_initial: user ? (user.email || '?')[0] : 'G',
  })

  if (error) throw error
}

// The tap-to-confirm ("confirmed by N riders") action on a report.
export async function confirmUpdate(id) {
  const { data: sessionData } = await supabase.auth.getSession()
  const userId = sessionData.session?.user?.id
  const { data: existing, error: lookupError } = await supabase.from('station_updates').select('*').eq('id', id).single()
  if (lookupError) throw lookupError
  const current = mapRow(existing)
  const interaction = getReportInteraction(current, userId)
  if (interaction.isOwn) throw new Error('Other passengers can confirm your report. You cannot confirm it yourself.')
  if (interaction.hasConfirmed) return current
  let visitorId = null
  if (typeof window !== 'undefined') {
    visitorId = window.localStorage.getItem('rail-dashboard-visitor-id')
    if (!visitorId) {
      visitorId = crypto.randomUUID()
      window.localStorage.setItem('rail-dashboard-visitor-id', visitorId)
    }
  }

  const { error } = await supabase.rpc('increment_confirms', {
    update_id: id,
    visitor_id: visitorId,
  })
  if (error) throw error
  rememberReportInteraction(id, 'confirmed', userId)
  const { data: updated, error: refreshError } = await supabase.from('station_updates').select('*').eq('id', id).single()
  if (refreshError) throw refreshError
  const report = mapRow(updated)
  window.dispatchEvent(new CustomEvent('station-report-saved', { detail: report }))
  return report
}
