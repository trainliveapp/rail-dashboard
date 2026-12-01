import { useRef, useState } from 'react'
import useReportDialog from '../lib/useReportDialog'
import useBottomSheet from '../lib/useBottomSheet'
import { createPortal } from 'react-dom'
import { X, ArrowRight } from 'lucide-react'
import { reportCategories } from '../data/mockData'
import { postReport, undoReport } from '../lib/stationUpdates'
import useReportCooldown from '../lib/useReportCooldown'
import { resolveReportStation } from '../lib/reportStations'
import ReportStationSearch from './ReportStationSearch'
import ReportCategoryImage from './ReportCategoryImage'

// Category -> badge styling shown on the report in JourneyResults. Most
// categories are informational (blue), a few carry more weight and get the
// amber/rose treatment already used elsewhere in the app for warnings.
const categoryTone = {
  delays: 'amber',
  police: 'amber',
  revenue: 'amber',
  antisocial: 'amber',
  harassment_violence: 'amber',
  fare_dodgers: 'amber',
  suspicious_behaviour: 'amber',
  safety: 'amber',
}


export default function ReportIssueModal({ initialStation = null, onClose, onReportSubmitted }) {
  const closeRef = useRef(onClose)
  const panelRef = useReportDialog(() => closeRef.current(), { watchBack: true })
  const [category, setCategory] = useState('')
  const [stationQuery, setStationQuery] = useState(initialStation?.name || '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const { requestClose, handleProps } = useBottomSheet({
    panelRef, onClose, busy: submitting,
    dirty: !saved && Boolean(category || stationQuery !== (initialStation?.name || '')),
    discardMessage: 'Discard your unsent issue report?',
  })
  closeRef.current = requestClose
  const cooldown = useReportCooldown()

  const matchedStation = resolveReportStation(stationQuery)
  const canUndo = cooldown.canUndo(matchedStation?.canonicalId, matchedStation?.name, category)

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (submitting) return
    if (!matchedStation) {
      setError('Please select a station from the search results.')
      return
    }
    const cat = reportCategories.find((c) => c.key === category)
    if (!cat) {
      setError('Please select an issue to report.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const report = {
        stationId: matchedStation.canonicalId,
        stationName: matchedStation.name,
        category,
        label: cat.label.toUpperCase(),
        tone: categoryTone[category] || 'blue',
        message: `${cat.label} reported at ${matchedStation.name}.`,
        whereOn: null,
      }
      const savedReport = canUndo ? await undoReport(cooldown.reportId(matchedStation.canonicalId, matchedStation.name, category)) : await postReport(report)
      setSaved(true)
      onReportSubmitted?.(savedReport)
    } catch (err) {
      setError(err.message || 'Could not submit that report, try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div className="report-overlay report-issue-overlay viewport-overlay fixed inset-0 z-[2000] flex items-center justify-center p-3 sm:p-4 bg-slate-900/40"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onTouchMove={(event) => event.stopPropagation()}
    >
      <form ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="report-title" onSubmit={handleSubmit} className="report-panel report-issue-panel bg-slate-50 rounded-3xl shadow-2xl p-4 sm:p-8">
        <button type="button" className="report-sheet-handle" aria-label="Close issue report" {...handleProps}><span aria-hidden="true" /></button>
        <div className="flex shrink-0 items-start justify-between gap-3 mb-4">
          <div>
            <h2 id="report-title" className="text-xl font-bold text-slate-900">Seen Something?</h2>
          </div>
          <button type="button" onClick={requestClose} aria-label="Close" className="report-issue-close w-11 h-11 rounded-full bg-white flex items-center justify-center text-slate-500 shrink-0">
            <X size={16} />
          </button>
        </div>

        <div className="min-w-0">
        <ReportStationSearch value={stationQuery} onChange={(value) => {
          setStationQuery(value)
          setSaved(false)
          setError('')
        }} />

        <div className="report-options mb-6">
          {reportCategories.map((cat) => {
            const active = category === cat.key
            const reported = cooldown.canUndo(matchedStation?.canonicalId, matchedStation?.name, cat.key)
            return (
              <button
                type="button"
                key={cat.key}
                disabled={submitting}
                onClick={() => {
                  setCategory(active ? '' : cat.key)
                  setSaved(false)
                  setError('')
                }}
                aria-pressed={active}
                className={`report-option flex flex-col items-center justify-center text-center gap-2 rounded-xl border px-3 py-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue ${active ? 'border-brand-blue bg-blue-50 text-brand-blue' : 'border-brand-line bg-white text-brand-slate hover:border-brand-blue hover:bg-blue-50'}`}
              >
                <span className="report-image-slot" aria-hidden="true">
                  <ReportCategoryImage category={cat.key} className="report-category-image" />
                </span>
                <span className="report-category-label">{cat.label}</span>
                <span className="report-category-status text-xs text-emerald-700" aria-hidden={!reported}>{reported ? 'Reported' : ''}</span>
              </button>
            )
          })}
        </div>

        <p role="status" className="mb-4 text-xs text-slate-600">{canUndo && 'Reported. Use Undo report if this was accidental. '}{cooldown.notice}</p>

        {error && (
          <div className="bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5 mb-4 text-xs text-amber-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full bg-blue-700 hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:bg-slate-300 disabled:text-slate-500 transition-colors text-white font-medium py-3.5 rounded-full flex items-center justify-center gap-2"
        >
          {submitting ? 'Saving…' : canUndo ? 'Undo report' : 'Submit report'} {!submitting && <ArrowRight size={16} />}
        </button>
        </div>
      </form>
    </div>,
    document.body
  )
}
