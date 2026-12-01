import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import ReportCategoryImage from './ReportCategoryImage'
import { stationReportCategories, lines } from '../data/mockData'
import { lineColorFor } from './lineColors'
import { getStationUpdates, postReport, undoReport, subscribeToStationUpdates, UPDATE_VISIBILITY_WINDOW_MS } from '../lib/stationUpdates'
import useReportCooldown from '../lib/useReportCooldown'
import { getStationScore, subscribeToStationReviews } from '../lib/stationRatings'
import StationReviewSummaryCard from './StationReviewSummaryCard'
import StationReviewCategoryList from './StationReviewCategoryList'
import readReviewsIcon from '../assets/06_read_reviews.svg'
import writeReviewIcon from '../assets/07_write_review.svg'

const lineIdFor = (line) => {
  const rawName = typeof line === 'string' ? line : line?.id || line?.name
  if (!rawName) return ''
  const normalized = String(rawName).trim().toLowerCase().replace(/\s+line$/, '')
  const aliases = {
    'hammersmith & city': 'hammersmith-city',
    'hammersmith and city': 'hammersmith-city',
    'london overground': 'overground',
    overground: 'overground',
    tramlink: 'tram',
    'waterloo & city': 'waterloo-city',
    'waterloo and city': 'waterloo-city',
  }
  return aliases[normalized] || normalized.replace(/[^a-z0-9]+/g, '-')
}

const lineOrder = new Map(lines.map((line, index) => [lineIdFor(line.name), index]))

export default function StationReportSummary({ station, onRate, onViewReviews, reviewView, reviewContent, mobile = false }) {
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [score, setScore] = useState(null)
  const [reportError, setReportError] = useState(false)
  const [scoreError, setScoreError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [submittingCategories, setSubmittingCategories] = useState(() => new Set())
  const [submitNotice, setSubmitNotice] = useState('')
  const [submitError, setSubmitError] = useState('')
  const cooldown = useReportCooldown()
  const submittingRef = useRef(new Set())
  const currentStationRef = useRef(station.id)
  currentStationRef.current = station.id
  const bodyRef = useRef(null)
  const reviewRef = useRef(null)

  useEffect(() => {
    if (reviewView && bodyRef.current && reviewRef.current) {
      bodyRef.current.scrollTop = reviewRef.current.offsetTop - 12
    }
  }, [reviewView])

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    setSubmitNotice('')
    setSubmitError('')
  }, [station.id])

  const reportIssue = async (category) => {
    const pendingKey = `${station.id}:${category.key}`
    if (submittingRef.current.has(pendingKey)) return
    const undoing = cooldown.canUndo(station.id, station.name, category.key)
    submittingRef.current.add(pendingKey)
    setSubmittingCategories(new Set(submittingRef.current))
    setSubmitNotice('')
    setSubmitError('')
    const stationId = station.id
    try {
      const savedReport = undoing ? await undoReport(cooldown.reportId(station.id, station.name, category.key)) : await postReport({
        stationId,
        stationName: station.name,
        category: category.key,
        label: category.label.toUpperCase(),
        tone: category.tone,
        message: `${category.label} reported at ${station.name}.`,
        whereOn: 'station',
        scope: 'station_wide',
        affectedLineIds: [],
      })
      if (currentStationRef.current !== stationId) return
      setReports((current) => [savedReport, ...current.filter((report) => report.id !== savedReport.id)])
      setSubmitNotice(undoing ? 'Report deselected. You can select the correct issue now.' : `${category.label} reported. Tap the same issue again to deselect.`)
    } catch (error) {
      if (currentStationRef.current === stationId) setSubmitError(error.message || 'Could not save your report. Tap the issue to try again.')
    } finally {
      submittingRef.current.delete(pendingKey)
      setSubmittingCategories(new Set(submittingRef.current))
    }
  }

  useEffect(() => {
    let cancelled = false
    let reportRequest = 0
    let scoreRequest = 0
    setLoading(true)
    setReports([])
    setScore(null)
    const refreshReports = async () => {
      const request = ++reportRequest
      try {
        const rows = await getStationUpdates([station.name], { all: true })
        if (!cancelled && request === reportRequest) { setReports(rows); setReportError(false) }
      } catch { if (!cancelled && request === reportRequest) setReportError(true) }
      finally { if (!cancelled && request === reportRequest) setLoading(false) }
    }
    const refreshScore = async () => {
      const request = ++scoreRequest
      try {
        const value = await getStationScore(station.id)
        if (!cancelled && request === scoreRequest) { setScore(value); setScoreError(false) }
      } catch { if (!cancelled && request === scoreRequest) setScoreError(true) }
    }
    refreshReports()
    refreshScore()
    const unsubscribe = subscribeToStationUpdates([station.name], refreshReports)
    const unsubscribeReviews = subscribeToStationReviews(station.id, refreshScore)
    const timer = setInterval(() => { refreshReports(); refreshScore() }, 60000)
    return () => { cancelled = true; clearInterval(timer); unsubscribe(); unsubscribeReviews() }
  }, [station.id, station.name, revision])

  const activeReports = reports.filter((r) => r.kind === 'report' && ['ACTIVE', 'CONFIRMED'].includes(r.status) && Date.now() - new Date(r.createdAt).getTime() < UPDATE_VISIBILITY_WINDOW_MS)
  const counts = Object.fromEntries(stationReportCategories.map((cat) => [cat.key, activeReports.filter((r) => r.category === cat.key).length]))
  const stationLines = [...new Map((station.lines || []).map((entry) => {
    const source = typeof entry === 'string' ? lines.find((line) => line.name === entry) || { name: entry } : entry
    const id = lineIdFor(source)
    if (!id || !source?.name) return null
    return [id, { id, name: source.name, color: source.color || lineColorFor(source.name) || '#777' }]
  }).filter(Boolean)).values()]
    .sort((a, b) => (lineOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (lineOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name, 'en-GB'))
  const reviewActionClass = 'flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-blue-600'

  return <div className={`station-summary ${mobile ? 'station-summary--mobile' : 'w-[min(27.5rem,calc(100vw-3rem))]'} overflow-hidden rounded-xl bg-white text-slate-900 shadow-xl`}>
    <header className={`station-summary-header shrink-0 bg-gradient-to-r from-blue-900 to-blue-600 ${mobile ? 'px-3 py-2 pr-12' : 'px-4 py-3 pr-14'}`}>
      <h3 className="station-summary-title break-words text-lg font-bold leading-tight text-white">{station.name}</h3>
      {stationLines.length > 0 && <div className="station-summary-lines">
        {mobile ? <div className="station-summary-lines-row">
          <div className="station-summary-line-dots">
            {stationLines.map((line) => <span key={line.id} className="station-summary-line-dot" role="img" aria-label={line.name} title={line.name} style={{ backgroundColor: line.color }} />)}
          </div>
        </div> : <div className="flex flex-wrap gap-1">{stationLines.map((line) => <span key={line.id} className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-white" style={{ backgroundColor: line.color }}>{line.name}</span>)}</div>}
      </div>}
    </header>
    <div ref={bodyRef} className={`station-summary-body relative min-h-0 overflow-y-auto overscroll-contain ${mobile ? 'p-2.5' : 'max-h-[min(65dvh,560px)] p-3'}`}>
      <h4 className="mb-1 text-sm font-bold">Seen Something?</h4>
      <p className="!mt-0 !mb-3 text-xs text-slate-600">Tap an issue to report it across the whole station; tap again to deselect. Each issue counts once per person within 5 minutes. Use the detailed report form to choose specific lines.</p>
      {submitNotice && <p role="status" className="!my-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{submitNotice}</p>}
      {submitError && <p role="alert" className="!my-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{submitError}</p>}
      <div className="station-report-grid mb-2 grid grid-cols-3 gap-2" aria-busy={submittingCategories.size > 0}>
        {stationReportCategories.map((cat) => {
          const reported = cooldown.canUndo(station.id, station.name, cat.key)
          const saving = submittingCategories.has(`${station.id}:${cat.key}`)
          return <button type="button" key={cat.key} onClick={() => reportIssue(cat)} disabled={saving} aria-pressed={reported} aria-label={`${reported ? 'Deselect' : 'Report'} ${cat.label} at ${station.name}`} className="station-report-tile flex min-w-0 flex-col items-center justify-center gap-2 rounded-xl border border-brand-line bg-white px-3 py-4 text-center text-sm font-medium text-brand-slate transition-colors hover:border-brand-blue hover:bg-blue-50 aria-pressed:border-brand-blue aria-pressed:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-60">
          <span className="report-image-slot" aria-hidden="true">
            <ReportCategoryImage category={cat.key} className="report-category-image" />
          </span>
          <span className="flex min-h-9 items-center break-words leading-tight">{cat.label}</span>{saving ? <span role="status" className="flex items-center gap-1 text-xs"><Loader2 size={14} className="animate-spin" /> Saving…</span> : <strong className={`text-xs ${counts[cat.key] > 0 ? 'text-red-600' : 'text-slate-500'}`}>{loading || reportError ? '—' : counts[cat.key]}</strong>}
        </button>})}
      </div>
      <div ref={reviewRef}>
      {reviewContent || <>
      <h4 className="mb-1 text-xs font-bold">Station reviews</h4>
      {scoreError ? <p role="alert" className="!my-2 text-center text-xs text-slate-500">Reviews could not be loaded. <button type="button" onClick={() => setRevision((n) => n + 1)} className="font-semibold text-blue-700">Try again</button></p> : <div className="station-review-presentation">
        <StationReviewSummaryCard score={score} />
        <StationReviewCategoryList categoryScores={score?.categoryScores} />
      </div>}
      <div className="station-review-actions"><button type="button" onClick={onViewReviews} aria-label="Read reviews" className={`${reviewActionClass} border border-slate-300 bg-white text-brand-blue hover:bg-slate-50`}><img src={readReviewsIcon} alt="" aria-hidden="true" className="h-5 w-5 shrink-0" /><span>Read Reviews</span></button><button type="button" onClick={onRate} aria-label="Write a review" className={`${reviewActionClass} bg-yellow-400 text-slate-900 hover:bg-yellow-300`}><img src={writeReviewIcon} alt="" aria-hidden="true" className="h-5 w-5 shrink-0" /><span>Write a Review</span></button></div>
      </>}
      </div>
    </div>
  </div>
}
