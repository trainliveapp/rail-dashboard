import { useEffect, useRef, useState } from 'react'
import { ChevronDown, MapPin, X } from 'lucide-react'
import { findReportStations, reportStations, resolveReportStation } from '../lib/reportStations'
import { getStationCatalogue } from '../lib/stationCatalogue'

export default function ReportStationSearch({ value, onChange, onSelect, selectedStationId, id = 'report-station', label = 'Search Station', findStations = findReportStations, resolveStation = resolveReportStation }) {
  const [open, setOpen] = useState(false)
  const [browseAll, setBrowseAll] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [visibleCount, setVisibleCount] = useState(100)
  const [stationOptions, setStationOptions] = useState(reportStations)
  const [catalogueLoading, setCatalogueLoading] = useState(true)
  const [catalogueError, setCatalogueError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const matches = findStations(browseAll ? '' : value, stationOptions)
  const visibleMatches = matches.slice(0, visibleCount)
  const selected = selectedStationId
    ? stationOptions.find((station) => station.canonicalId === selectedStationId)
    : resolveStation(value, stationOptions)

  useEffect(() => {
    let active = true
    setCatalogueLoading(true)
    getStationCatalogue().then((catalogue) => {
      if (!active) return
      setStationOptions(catalogue)
      setCatalogueError(false)
    }).catch((error) => {
      console.error(error)
      if (active) setCatalogueError(true)
    }).finally(() => {
      if (active) setCatalogueLoading(false)
    })
    return () => { active = false }
  }, [loadAttempt])

  useEffect(() => {
    if (open && activeIndex >= 0) {
      listRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' })
    }
  }, [open, activeIndex])

  const choose = (station) => {
    onChange(station.name)
    onSelect?.(station)
    inputRef.current?.focus()
    setOpen(false)
    setActiveIndex(-1)
  }

  const handleKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      if (event.key === 'ArrowUp' && activeIndex < 0) setVisibleCount(matches.length)
      setActiveIndex((index) => {
        if (!matches.length) return -1
        if (index >= visibleCount - 1 && index < matches.length - 1) {
          setVisibleCount((count) => count + 100)
        }
        if (index < 0) return event.key === 'ArrowDown' ? 0 : matches.length - 1
        return Math.max(0, Math.min(matches.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
      })
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      if (matches[activeIndex]) choose(matches[activeIndex])
      else if (matches.length === 1) choose(matches[0])
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="relative z-40 mb-6" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <label htmlFor={id} className="text-sm font-semibold text-slate-800 mb-2 block">{label}</label>
      <div className="rounded-2xl bg-blue-50 p-3">
      <div className="flex items-center gap-1 rounded-md border border-blue-200 bg-white py-1.5 pl-3 pr-1.5 focus-within:border-brand-blue focus-within:ring-1 focus-within:ring-brand-blue">
        <div className="min-w-0 flex-1">
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
          aria-describedby={`${id}-help`}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            onChange(event.target.value)
            onSelect?.(null)
            setBrowseAll(false)
            setOpen(true)
            setActiveIndex(-1)
            setVisibleCount(100)
          }}
          onKeyDown={handleKeyDown}
          placeholder="Station Name"
          required
          autoComplete="off"
          className="block w-full min-w-0 bg-transparent text-base leading-6 text-blue-700 outline-none placeholder:text-blue-700"
        />
        </div>
        {value && (
          <button
            type="button"
            aria-label="Clear station search"
            onClick={() => {
              onChange('')
              onSelect?.(null)
              setBrowseAll(false)
              setActiveIndex(-1)
              setVisibleCount(100)
              inputRef.current?.focus()
              setOpen(true)
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-brand-blue hover:bg-blue-50"
          >
            <X size={20} strokeWidth={1.5} />
          </button>
        )}
        <button
          type="button"
          aria-label={open ? 'Close station list' : 'Browse all stations'}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          onClick={() => {
            const nextOpen = !open
            inputRef.current?.focus()
            setBrowseAll(true)
            setActiveIndex(-1)
            setVisibleCount(100)
            setOpen(nextOpen)
          }}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-brand-blue hover:bg-blue-50"
        >
          <ChevronDown size={18} className={open ? 'rotate-180' : ''} />
        </button>
      </div>
      </div>
      <p id={`${id}-help`} className="sr-only">Type a name or three-letter code, or use the arrow to browse all stations.</p>
      {catalogueError && (
        <p role="alert" className="mt-2 text-xs text-amber-800">
          The full station catalogue could not be loaded. Results may be incomplete.{' '}
          <button type="button" className="font-semibold underline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
            Try again
          </button>
        </p>
      )}
      {open && (
        <div className="relative z-50 mt-2 rounded-md border border-slate-300 bg-white shadow-[0_3px_10px_rgba(15,23,42,0.28)]">
          <p role="status" className={matches.length ? 'sr-only' : 'relative rounded-md bg-white px-3 py-3 text-sm text-slate-500'}>
            {matches.length
              ? `${matches.length.toLocaleString('en-GB')} stations${browseAll || !value.trim() ? ' · A–Z' : ' found'}${catalogueLoading ? ' · Loading full catalogue…' : ''}`
              : catalogueLoading ? 'Loading the full station catalogue…' : 'No stations found. Try another name or code.'}
          </p>
          <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label="Stations" className="station-search-options no-scrollbar relative overflow-y-auto overscroll-contain rounded-md bg-white">
            {visibleMatches.map((station, index) => {
              const matchStart = browseAll ? -1 : station.name.toLowerCase().indexOf(value.trim().toLowerCase())
              const matchLength = value.trim().length
              return (
              <li
                id={`${id}-option-${index}`}
                key={station.canonicalId}
                role="option"
                aria-selected={selected?.canonicalId === station.canonicalId}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(station)}
                className={`flex min-h-11 cursor-pointer items-center gap-2 border-b border-slate-200 px-3 py-2.5 text-[13px] leading-5 text-slate-900 last:border-b-0 hover:bg-blue-50 hover:inset-ring-2 hover:inset-ring-brand-blue ${activeIndex === index || selected?.canonicalId === station.canonicalId ? 'bg-blue-50 inset-ring-2 inset-ring-brand-blue' : ''}`}
              >
                <MapPin className="h-5 w-6 shrink-0 text-brand-blue" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  {matchStart >= 0 && matchLength > 0 ? <>
                    {station.name.slice(0, matchStart)}
                    <strong className="font-semibold">{station.name.slice(matchStart, matchStart + matchLength)}</strong>
                    {station.name.slice(matchStart + matchLength)}
                  </> : station.name}
                  {station.code && <span className="whitespace-nowrap"> ({station.code})</span>}
                  {(station.locality || station.parent_locality || station.network_names?.length > 0) && (
                    <span className="block text-xs text-slate-500">
                      {[station.locality || station.parent_locality, station.network_names?.join(', ')].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </span>
              </li>
              )
            })}
          </ul>
          {visibleMatches.length < matches.length && (
            <button
              type="button"
              className="w-full border-t border-slate-200 px-3 py-3 text-sm font-semibold text-brand-blue"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setVisibleCount((count) => count + 100)}
            >
              Show more stations ({(matches.length - visibleMatches.length).toLocaleString('en-GB')} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  )
}
