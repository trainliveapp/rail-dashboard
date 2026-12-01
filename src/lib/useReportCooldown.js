import { useEffect, useState } from 'react'
import { ensureSupabaseSession } from './chatIdentity'
import { canUndoReport, getIconSubmission, readReportSubmission, reportSubmissionStorageKey, REPORT_COOLDOWN_MS } from './reportCooldown'
import { refreshReportSubmission } from './stationUpdates'
import { supabase } from './supabaseClient'

export default function useReportCooldown() {
  const [reporterId, setReporterId] = useState(null)
  const [state, setState] = useState([])
  const [now, setNow] = useState(Date.now)
  const [captchaToken, setCaptchaToken] = useState('')
  const [requiresCaptcha, setRequiresCaptcha] = useState(false)
  const [identityError, setIdentityError] = useState('')

  useEffect(() => {
    let active = true
    const restore = async () => {
      try {
        const { user } = await ensureSupabaseSession(supabase, captchaToken)
        if (!active) return
        setReporterId(user.id)
        setState(readReportSubmission(user.id))
        setNow(Date.now())
        setRequiresCaptcha(false)
        setIdentityError('')

        const result = await refreshReportSubmission(captchaToken)
        if (active && result?.reporterId === user.id) {
          setState(result.states)
          setNow(Date.now())
        }
      } catch (error) {
        if (!active) return
        if (error?.code === 'CAPTCHA_REQUIRED') {
          setRequiresCaptcha(true)
          setIdentityError('')
          return
        }
        setRequiresCaptcha(false)
        setIdentityError(error?.message || 'Could not restore report cooldowns.')
        console.error('Could not restore report cooldowns:', error)
      }
    }

    restore()
    return () => { active = false }
  }, [captchaToken])

  useEffect(() => {
    if (!reporterId) return undefined
    const update = (event) => {
      if (event.type === 'storage' && event.key && event.key !== reportSubmissionStorageKey(reporterId)) return
      setState(readReportSubmission(reporterId))
      setNow(Date.now())
    }
    window.addEventListener('report-submission-changed', update)
    window.addEventListener('storage', update)
    return () => {
      window.removeEventListener('report-submission-changed', update)
      window.removeEventListener('storage', update)
    }
  }, [reporterId])

  useEffect(() => {
    if (!reporterId) return undefined
    let active = true
    const refresh = async () => {
      setNow(Date.now())
      if (document.visibilityState === 'hidden') return
      try {
        const result = await refreshReportSubmission()
        if (!active || !result) return
        setReporterId(result.reporterId)
        setState(result.states)
        setNow(Date.now())
        setIdentityError('')
      } catch (error) {
        if (!active) return
        setIdentityError(error?.message || 'Could not refresh report cooldowns.')
        console.error('Could not refresh report cooldowns:', error)
      }
    }
    const onVisibilityChange = () => {
      setNow(Date.now())
      if (document.visibilityState === 'visible') refresh()
    }
    const onPageShow = () => refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pageshow', onPageShow)
    }
  }, [reporterId])

  useEffect(() => {
    if (!reporterId) return undefined
    let timer
    const scheduleNextExpiry = () => {
      window.clearTimeout(timer)
      if (document.visibilityState === 'hidden') return
      const nextExpiry = state.reduce((earliest, submission) => {
        const expiresAt = Number(submission.expiresAt)
        const reportIsActive = !submission.undone &&
          ['ACTIVE', 'CONFIRMED'].includes(submission.report?.status || 'ACTIVE')
        return reportIsActive && expiresAt > now ? Math.min(earliest, expiresAt) : earliest
      }, Number.POSITIVE_INFINITY)
      if (!Number.isFinite(nextExpiry)) return
      timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, nextExpiry - Date.now()))
    }
    scheduleNextExpiry()
    document.addEventListener('visibilitychange', scheduleNextExpiry)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', scheduleNextExpiry)
    }
  }, [reporterId, state, now])

  return {
    state,
    now,
    captchaToken,
    setCaptchaToken,
    requiresCaptcha,
    identityError,
    notice: `Tap an issue to report it; tap again to deselect. Each issue counts once per person within ${REPORT_COOLDOWN_MS / 60000} minutes.`,
    canUndo: (stationId, stationName, category) => canUndoReport(state, stationId, stationName, category, now),
    reportId: (stationId, stationName, category) => getIconSubmission(state, stationId, stationName, category)?.report?.id,
  }
}
