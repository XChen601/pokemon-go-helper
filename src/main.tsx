import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  CircleHelp,
  CloudUpload,
  Download,
  Layers,
  LayoutGrid,
  List,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Medal,
  PencilLine,
  Radio,
  ScanLine,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  byId,
  entryKey,
  example,
  format,
  formatPercentile,
  ivPercent,
  type Entry,
  type MaxLevel,
  type Result,
} from './rank'
import { LiveScan, VideoUpload } from './LiveScan'
import { isRecording } from './recording'
import type { ScanRecord } from './live'
import { CaptureQueue } from './liveQueue'
import { countSpeciesCopies, defaultSortDirection, sortCollection, type CollectionSort, type SortDirection } from './collectionSort'
import { collectionHighlight, highIVSource, markCollectionLeaders } from './collectionBest'
import { createCollectionSearch } from './collectionSearch'
import { CollectionReportDialog } from './CollectionReportDialog'
import { bestByLeague, bestPvPokeByLeague, compareFamily } from './evolutions'
import { EvolutionTable } from './EvolutionTable'
import { Insight, LeagueCard, Profile, PvPokeRankLabel } from './Results'
import { Portrait } from './Artwork'
import { Details, Dialog, Editor, Help, Settings } from './Dialogs'
import { analyzeFile, analyzePixels } from './ocr'
import './style.css'
import './live.css'

type View = 'checker' | 'collection' | 'live' | { recording: File }
type CollectionLayout = 'list' | 'grid'
type Modal =
  'settings' | 'help' | 'edit' | 'manual' | 'review' | 'failure' | { form: Entry; result: Result } | null
type Toast = { message: string; undo?: () => void }

function load<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}

function CollectionBestMedal({ metric }: { metric: string }) {
  const label = `Gold medal for the highest ${metric} percentage in this evolution family`
  return (
    <span className="collection-best-medal" role="img" aria-label={label} title={label}>
      <Medal size={16} aria-hidden="true" />
    </span>
  )
}

function Collection({
  items,
  max,
  open,
  remove,
  removeMany,
  clearAll,
  add,
}: {
  items: Entry[]
  max: MaxLevel
  open: (e: Entry) => void
  remove: (e: Entry) => void
  removeMany: (entries: Entry[]) => boolean
  clearAll: () => boolean
  add: () => void
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<CollectionSort>('recent')
  const [direction, setDirection] = useState<SortDirection>(() => defaultSortDirection('recent'))
  const [include, setInclude] = useState(true)
  const [medalistsOnly, setMedalistsOnly] = useState(false)
  const [highIVOnly, setHighIVOnly] = useState(false)
  const [highlight, setHighlight] = useState(() => load<boolean>('rankdex.highlightHighIV', true))
  const [layout, setLayout] = useState<CollectionLayout>(() => {
    const saved = load<string>('rankdex.collectionView', 'list')
    return saved === 'grid' ? 'grid' : 'list'
  })
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [confirmClear, setConfirmClear] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  function savePreference(key: string, value: CollectionLayout | boolean) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Non-critical preference; keep in-memory choice if storage is unavailable.
    }
  }
  function changeLayout(next: CollectionLayout) {
    setLayout(next)
    savePreference('rankdex.collectionView', next)
  }
  const families = useMemo(
    () =>
      items.map((entry) => ({
        entry,
        key: entryKey(entry),
        pokemon: byId.get(entry.id)!,
        family: compareFamily(entry, max),
      })),
    [items, max],
  )
  const ranked = useMemo(
    () =>
      markCollectionLeaders(
        families.map((row) => {
          const ranks = bestByLeague(row.family, include)
          const pvpokeRanks = bestPvPokeByLeague(row.family, include)
          return { ...row, ranks, pvpokeRanks, highIV: highIVSource({ entry: row.entry, ranks }) }
        }),
      ),
    [families, include],
  )
  const matchesSearch = useMemo(() => createCollectionSearch(query, include), [query, include])
  const copyCounts = useMemo(() => countSpeciesCopies(items, include), [items, include])
  const sorted = useMemo(
    () => sortCollection(ranked, sort, direction, copyCounts, include),
    [ranked, sort, direction, copyCounts, include],
  )
  const visible = sorted.filter(
    ({ entry, leaders, highIV }) =>
      matchesSearch(entry.id) &&
      (!medalistsOnly || Object.values(leaders).some(Boolean)) &&
      (!highIVOnly || highIV !== undefined),
  )
  const copyLabel = (id: string) => {
    const count = copyCounts.get(id)!
    return `${count} ${include ? 'family ' : ''}${count === 1 ? 'copy' : 'copies'}`
  }
  const directionLabel = direction === 'asc' ? 'Ascending' : 'Descending'
  const directionAction = `Sort order: ${directionLabel}. Switch to ${direction === 'asc' ? 'descending' : 'ascending'}`
  if (!items.length)
    return (
      <section className="empty card">
        <Bookmark size={36} />
        <h2>No saved Pokémon yet</h2>
        <p>Check a Pokémon, then save it here to compare its percentiles.</p>
        <button className="button save" onClick={add}>
          Open IV Checker
        </button>
      </section>
    )
  const validKeys = new Set(families.map((row) => row.key))
  const activeSelected = new Set([...selected].filter((key) => validKeys.has(key)))
  const selectedEntries = families
    .filter((row) => activeSelected.has(row.key))
    .map((row) => row.entry)
  const visibleKeys = visible.map((row) => row.key)
  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((key) => activeSelected.has(key))
  const filtered = visible.length < items.length
  const reportButton = (
    <button type="button" className="collection-tool" onClick={() => setReportOpen(true)}>
      <Download size={15} />
      Stats &amp; export
    </button>
  )
  const toggleSelect = (key: string) =>
    setSelected((prev) => {
      const next = new Set([...prev].filter((k) => validKeys.has(k)))
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const toggleSelectAll = () =>
    setSelected((prev) => {
      const next = new Set([...prev].filter((k) => validKeys.has(k)))
      if (allVisibleSelected) {
        for (const key of visibleKeys) next.delete(key)
      } else {
        for (const key of visibleKeys) next.add(key)
      }
      return next
    })
  const exitSelect = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const deleteSelected = () => {
    if (selectedEntries.length && removeMany(selectedEntries)) exitSelect()
  }
  const confirmClearAll = () => {
    if (clearAll()) {
      exitSelect()
      setConfirmClear(false)
    }
  }
  return (
    <section className="card collection">
      <div className="filters">
        <div className="field">
          <Search size={17} />
          <input
            type="search"
            aria-label="Search collection"
            placeholder="Search Pokémon"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="filter-controls">
          <select
            aria-label="Sort collection"
            value={sort}
            onChange={(e) => {
              const next = e.target.value as CollectionSort
              setSort(next)
              setDirection(defaultSortDirection(next))
            }}
          >
            <option value="recent">Date saved</option>
            <option value="name">Name</option>
            <option value="cp">CP</option>
            <option value="iv">Overall IV %</option>
            <option value="copies">Species copies</option>
            <option value="great">Great League percentile</option>
            <option value="ultra">Ultra League percentile</option>
            <option value="pvpokeGreat">PvPoke Great League rank</option>
            <option value="pvpokeUltra">PvPoke Ultra League rank</option>
          </select>
          <button
            type="button"
            className="sort-direction"
            aria-label={directionAction}
            title={directionAction}
            onClick={() => setDirection((current) => (current === 'asc' ? 'desc' : 'asc'))}
          >
            {direction === 'asc' ? <ArrowUp size={17} aria-hidden="true" /> : <ArrowDown size={17} aria-hidden="true" />}
            <span>{directionLabel}</span>
          </button>
          <div className="view-switch" role="group" aria-label="Collection view">
            <button
              type="button"
              aria-label="List view"
              title="List view"
              aria-pressed={layout === 'list'}
              onClick={() => changeLayout('list')}
            >
              <List size={17} />
            </button>
            <button
              type="button"
              aria-label="Grid view"
              title="Grid view"
              aria-pressed={layout === 'grid'}
              onClick={() => changeLayout('grid')}
            >
              <LayoutGrid size={17} />
            </button>
          </div>
        </div>
      </div>
      <div className={'collection-bar' + (selecting ? ' selecting' : '')}>
        {selecting ? (
          <>
            <div className="selection-summary">
              <button
                type="button"
                className="collection-tool"
                disabled={!visibleKeys.length}
                onClick={toggleSelectAll}
              >
                {allVisibleSelected
                  ? filtered
                    ? 'Deselect shown'
                    : 'Deselect all'
                  : filtered
                    ? 'Select shown'
                    : 'Select all'}
              </button>
              <span className="selected-count">{activeSelected.size} selected</span>
            </div>
            <div className="collection-actions">
              {reportButton}
              <button
                type="button"
                className="collection-tool danger"
                disabled={!selectedEntries.length}
                onClick={deleteSelected}
              >
                <Trash2 size={15} />
                Remove{selectedEntries.length > 0 ? ' (' + selectedEntries.length + ')' : ''}
              </button>
              <button type="button" className="collection-tool" onClick={exitSelect}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="collection-options">
              <label className="toggle">
                <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
                Include evolutions
              </label>
              <label className="toggle">
                <input type="checkbox" checked={medalistsOnly} onChange={(e) => setMedalistsOnly(e.target.checked)} />
                Medalists only
              </label>
              <label className="toggle">
                <input type="checkbox" checked={highIVOnly} onChange={(e) => setHighIVOnly(e.target.checked)} />
                Only IV &gt;95%
              </label>
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={highlight}
                  onChange={(e) => {
                    setHighlight(e.target.checked)
                    savePreference('rankdex.highlightHighIV', e.target.checked)
                  }}
                />
                Highlight IV &gt;95%
              </label>
            </div>
            <div className="collection-actions">
              {reportButton}
              <button
                type="button"
                className="collection-tool"
                onClick={() => {
                  setSelected(new Set())
                  setSelecting(true)
                }}
              >
                <ListChecks size={16} />
                Select
              </button>
              <button
                type="button"
                className="collection-tool danger"
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 size={15} />
                Clear all
              </button>
            </div>
          </>
        )}
      </div>
      {include && (
        <p className="compare-note">
          Best IV percentile and PvPoke rank per league across each Pokémon and its eligible evolutions. When CP is
          unknown, all stages are considered. Select a Pokémon for the full comparison.
        </p>
      )}
      <p className="collection-best-note">
        <Medal size={16} aria-hidden="true" /> One medal per evolution family in each category.
      </p>
      {visible.length > 0 && layout === 'list' && (
        <div className="collection-list">
          {visible.map((row) => {
            const { entry, key, pokemon, ranks, pvpokeRanks, family, leaders } = row
            const label = collectionHighlight(row.highIV, highlight)
            const checked = activeSelected.has(key)
            return (
              <div
                className={
                  'item' + (label ? ' high-rank' : '') + (selecting ? ' selecting' : '') + (checked ? ' selected' : '')
                }
                key={key}
              >
                <button
                  type="button"
                  className="item-content"
                  aria-pressed={selecting ? checked : undefined}
                  onClick={() => (selecting ? toggleSelect(key) : open(entry))}
                >
                  {selecting && (
                    <span className={'select-check' + (checked ? ' checked' : '')} aria-hidden="true">
                      {checked && <Check size={14} strokeWidth={3} />}
                    </span>
                  )}
                  <Portrait pokemon={pokemon} />
                  <div>
                    <h3>{pokemon.name}</h3>
                    {sort === 'copies' && <span>{copyLabel(entry.id)}</span>}
                    <span>
                      {entry.cp ? 'CP ' + format(entry.cp) + ' · ' : ''}
                      {entry.ivs.join(' / ')} ·{' '}
                      <span className="collection-percent">
                        {ivPercent(entry.ivs)}
                        {leaders.iv && <CollectionBestMedal metric="Overall IV" />}
                      </span>
                    </span>
                    {family.rows.length > 1 && (
                      <span className="paths">
                        {family.rows.length - 1} evolution{family.rows.length > 2 ? 's' : ''}
                      </span>
                    )}
                    {label && <span className="high-rank-label">{label}</span>}
                  </div>
                  {ranks.map(({ result: r, pokemon: best }, i) => (
                    <div className="metric" key={r.cap}>
                      <span>{r.cap === 1500 ? 'Great' : 'Ultra'} League</span>
                      <b className="collection-percent" title={r.overCap ? undefined : 'IV rank #' + format(r.rank)}>
                        {r.overCap ? 'Over cap' : formatPercentile(r.percentile)}
                        {leaders[r.cap === 1500 ? 'great' : 'ultra'] && (
                          <CollectionBestMedal metric={r.cap === 1500 ? 'Great League' : 'Ultra League'} />
                        )}
                      </b>
                      {include && !r.overCap && <span>{best.name}</span>}
                      <PvPokeRankLabel standing={pvpokeRanks[i]} ivFormId={best.id} overCap={r.overCap} />
                    </div>
                  ))}
                </button>
                {!selecting && (
                  <button
                    className="round remove"
                    aria-label={'Remove ' + pokemon.name}
                    onClick={() => remove(entry)}
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {visible.length > 0 && layout === 'grid' && (
        <div className="collection-grid">
          {visible.map((row) => {
            const { entry, key, pokemon, ranks, pvpokeRanks, family, leaders } = row
            const label = collectionHighlight(row.highIV, highlight)
            const checked = activeSelected.has(key)
            return (
              <div className={'grid-card' + (label ? ' high-rank' : '') + (checked ? ' selected' : '')} key={key}>
                <button
                  type="button"
                  className="grid-card-content"
                  aria-pressed={selecting ? checked : undefined}
                  onClick={() => (selecting ? toggleSelect(key) : open(entry))}
                >
                  {selecting && (
                    <span className={'select-check' + (checked ? ' checked' : '')} aria-hidden="true">
                      {checked && <Check size={14} strokeWidth={3} />}
                    </span>
                  )}
                  <div className="grid-portrait">
                    <Portrait pokemon={pokemon} />
                  </div>
                  <div className="grid-meta">
                    <h3>{pokemon.name}</h3>
                    {sort === 'copies' && <span>{copyLabel(entry.id)}</span>}
                    <span>
                      {entry.cp ? 'CP ' + format(entry.cp) + ' · ' : ''}
                      <span className="collection-percent">
                        {ivPercent(entry.ivs)}
                        {leaders.iv && <CollectionBestMedal metric="Overall IV" />}
                      </span>
                    </span>
                    <span>{entry.ivs.join(' / ')}</span>
                    {family.rows.length > 1 && (
                      <span className="paths">
                        {family.rows.length - 1} evolution{family.rows.length > 2 ? 's' : ''}
                      </span>
                    )}
                    {label && <span className="high-rank-label">{label}</span>}
                  </div>
                  <div className="grid-leagues">
                    {ranks.map(({ result: r, pokemon: best }, i) => {
                      const league = r.cap === 1500 ? 'great' : 'ultra'
                      return (
                        <div className="grid-league" key={r.cap}>
                          <span>
                            <i className={'league-dot ' + league} aria-hidden="true" />
                            {r.cap === 1500 ? 'Great' : 'Ultra'}
                          </span>
                          <b className="collection-percent" title={r.overCap ? undefined : 'IV rank #' + format(r.rank)}>
                            {r.overCap ? 'Over cap' : formatPercentile(r.percentile)}
                            {leaders[league] && (
                              <CollectionBestMedal metric={r.cap === 1500 ? 'Great League' : 'Ultra League'} />
                            )}
                          </b>
                          {include && !r.overCap && <span className="best-form">{best.name}</span>}
                          <PvPokeRankLabel standing={pvpokeRanks[i]} ivFormId={best.id} overCap={r.overCap} />
                        </div>
                      )
                    })}
                  </div>
                </button>
                {!selecting && (
                  <button
                    className="round remove"
                    aria-label={'Remove ' + pokemon.name}
                    onClick={() => remove(entry)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {!visible.length && (
        <p className="nothing">
          {medalistsOnly || highIVOnly ? 'No Pokémon match these filters.' : 'No Pokémon match this search.'}
        </p>
      )}
      {reportOpen && (
        <CollectionReportDialog
          all={sorted}
          shown={visible}
          selected={sorted.filter(({ key }) => activeSelected.has(key))}
          include={include}
          close={() => setReportOpen(false)}
        />
      )}
      {confirmClear && (
        <Dialog title="Clear collection?" close={() => setConfirmClear(false)}>
          <p>
            {items.length === 1
              ? 'Remove 1 saved Pokémon'
              : 'Remove all ' + format(items.length) + ' saved Pokémon'}{' '}
            from your collection? You can undo right after clearing.
          </p>
          <div className="actions retry">
            <button type="button" className="button secondary" onClick={() => setConfirmClear(false)}>
              Cancel
            </button>
            <button type="button" className="button primary" onClick={confirmClearAll}>
              Clear collection
            </button>
          </div>
        </Dialog>
      )}
    </section>
  )
}

function App() {
  const [page, setPage] = useState<View>('checker')
  const recording = typeof page === 'object' ? page.recording : undefined
  const scanningMedia = page === 'live' || !!recording
  const [records, setRecords] = useState<ScanRecord[]>([])
  const [lastScan, setLastScan] = useState<ScanRecord>()
  const [processing, setProcessing] = useState(0)
  // Captures already accepted keep processing after Stop or a page change.
  const [queue] = useState(() => new CaptureQueue(analyzePixels, setProcessing))
  const [entry, setEntry] = useState<Entry>(example)
  const [showEvolutions, setShowEvolutions] = useState(true)
  const [collection, setCollection] = useState<Entry[]>(() => {
    const items = load<Entry[]>('rankdex.collection', [])
    return Array.isArray(items)
      ? items.filter(
          (p) =>
            byId.has(p?.id) &&
            Array.isArray(p.ivs) &&
            p.ivs.length === 3 &&
            p.ivs.every((v) => Number.isInteger(v) && v >= 0 && v <= 15),
        )
      : []
  })
  const currentCollection = useRef(collection)
  const [max, setMax] = useState(() => {
    const level = load<MaxLevel>('rankdex.level', 50)
    return [40, 50, 51].includes(level) ? level : 50
  })
  const [dialog, setDialog] = useState<Modal>(null)
  const [scanError, setScanError] = useState('')
  const [pending, setPending] = useState<Entry>()
  const [toast, notify] = useState<Toast>()
  const [scanning, setScanning] = useState(false)
  const [drag, setDrag] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const family = useMemo(() => compareFamily(entry, max), [entry, max])
  const ranks = bestByLeague(family, showEvolutions)
  const pvpokeRanks = bestPvPokeByLeague(family, showEvolutions)
  const saved = collection.some((p) => entryKey(p) === entryKey(entry))
  const close = () => setDialog(null)
  const show = (item: Entry) => {
    setEntry(item)
    setPage('checker')
    close()
    window.scrollTo({ top: 0 })
  }
  function persist(key: string, value: unknown) {
    try {
      localStorage.setItem('rankdex.' + key, JSON.stringify(value))
      return true
    } catch {
      notify({ message: 'Browser storage is unavailable. The change couldn’t be saved.' })
      return false
    }
  }
  function updateCollection(items: Entry[]) {
    if (!persist('collection', items)) return false
    currentCollection.current = items
    setCollection(items)
    return true
  }
  function saveScan(item: Entry): ScanRecord['status'] {
    // An older job may complete after another save but before a React render.
    const items = currentCollection.current
    const key = entryKey(item)
    if (items.some((existing) => entryKey(existing) === key)) return 'duplicate'
    return updateCollection([item, ...items]) ? 'saved' : 'review'
  }
  function removeItems(targets: Entry[], label?: string) {
    const previous = currentCollection.current
    const removedKeys = new Set(targets.map(entryKey))
    const removed = previous.filter((p) => removedKeys.has(entryKey(p)))
    if (!removed.length) return false
    const next = previous.filter((p) => !removedKeys.has(entryKey(p)))
    if (!updateCollection(next)) return false
    const message =
      label ??
      (removed.length === 1
        ? byId.get(removed[0].id)!.name + ' removed'
        : removed.length + ' Pokémon removed')
    notify({
      message,
      undo: () => {
        const current = currentCollection.current
        const currentKeys = new Set(current.map(entryKey))
        const prevKeys = new Set(previous.map(entryKey))
        const addedSince = current.filter((p) => !prevKeys.has(entryKey(p)))
        const restored = previous.filter((p) => {
          const k = entryKey(p)
          return currentKeys.has(k) || removedKeys.has(k)
        })
        updateCollection([...addedSince, ...restored])
      },
    })
    return true
  }
  function remove(item: Entry) {
    removeItems([item])
  }
  function clearCollection() {
    return removeItems(currentCollection.current, 'Collection cleared')
  }
  function save() {
    if (saved) {
      setPage('collection')
      return
    }
    if (saveScan({ id: entry.id, ivs: entry.ivs, cp: entry.cp }) === 'saved')
      notify({ message: byId.get(entry.id)!.name + ' saved to collection' })
  }
  function scanVideo(file: File) {
    close()
    notify(undefined)
    setPage({ recording: file })
    window.scrollTo({ top: 0 })
  }
  async function processFile(file?: File) {
    if (!file || scanning) return
    if (isRecording(file)) return scanVideo(file)
    close()
    notify(undefined)
    setScanning(true)
    try {
      const { review, ...scanned } = await analyzeFile(file)
      if (review) {
        setPending(scanned)
        setDialog('review')
      } else {
        show(scanned)
        notify({ message: 'Appraisal scanned. Use the pencil to correct any values.' })
      }
    } catch (error) {
      setScanError(error instanceof Error ? error.message : 'Try a clearer screenshot.')
      setDialog('failure')
    } finally {
      setScanning(false)
    }
  }
  useEffect(() => {
    if (toast) {
      const timer = window.setTimeout(() => notify(undefined), 5000)
      return () => clearTimeout(timer)
    }
  }, [toast])
  useEffect(() => {
    if (scanningMedia) return
    const paste = (e: ClipboardEvent) => {
      const file = e.clipboardData?.files[0]
      if (file && (file.type.startsWith('image/') || isRecording(file))) {
        e.preventDefault()
        void processFile(file)
      }
    }
    const over = (e: DragEvent) => {
      e.preventDefault()
      if (e.dataTransfer?.types.includes('Files')) setDrag(true)
    }
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDrag(false)
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      setDrag(false)
      void processFile(e.dataTransfer?.files[0])
    }
    window.addEventListener('paste', paste)
    window.addEventListener('drop', drop)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    return () => {
      window.removeEventListener('paste', paste)
      window.removeEventListener('drop', drop)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
    }
  }, [scanning, scanningMedia])
  const checking = page === 'checker'
  const details = (form: Entry, result: Result) => setDialog({ form, result })

  return (
    <>
      <header className="topbar">
        <div className="container top-inner">
          <button className="logo" onClick={() => setPage('checker')}>
            <img src="/rankdex.svg" alt="" />
            Rank<span>Dex</span>
          </button>
          <nav aria-label="Main">
            <button aria-current={checking ? 'page' : undefined} onClick={() => setPage('checker')}>
              <ScanLine />
              IV Checker
            </button>
            <button
              aria-current={scanningMedia ? 'page' : undefined}
              onClick={() => {
                notify(undefined)
                if (!scanningMedia) setPage('live')
              }}
            >
              <Radio />
              Live scan
              {processing > 0 && !scanningMedia && (
                <span className="count" aria-label={processing + ' processing'}>{processing}</span>
              )}
            </button>
            <button
              aria-current={page === 'collection' ? 'page' : undefined}
              onClick={() => setPage('collection')}
            >
              <Layers />
              Collection{collection.length > 0 && <span className="count">{collection.length}</span>}
            </button>
          </nav>
          <div className="tools">
            <button className="how" aria-label="How it works" onClick={() => setDialog('help')}>
              <CircleHelp />
              <span>How it works</span>
            </button>
            <button
              className="round"
              aria-label="Ranking settings"
              title="Ranking settings"
              onClick={() => setDialog('settings')}
            >
              <Settings2 />
            </button>
          </div>
        </div>
      </header>
      <main className="container">
        {scanningMedia ? (
          <LiveScan
            recording={recording}
            uploadVideo={scanVideo}
            closeVideo={() => setPage('live')}
            max={max}
            records={records}
            setRecords={setRecords}
            last={lastScan}
            setLast={setLastScan}
            queue={queue}
            processing={processing}
            save={saveScan}
            open={show}
            details={details}
            blocked={!!dialog}
          />
        ) : (
          <>
            <section className="intro">
              <div>
                <h1>{checking ? 'PvP IV Checker' : 'Collection'}</h1>
                <p>
                  {checking
                    ? 'Compare your Pokémon and its evolutions in Great and Ultra League.'
                    : collection.length + ' saved Pokémon · Level ' + max + ' cap'}
                </p>
              </div>
              <div className="actions entry-actions">
                <button className="button secondary" onClick={() => setDialog('manual')}>
                  <PencilLine />
                  Manual entry
                </button>
                <VideoUpload select={scanVideo} />
                <button className="button primary" onClick={() => upload.current?.click()}>
                  <Upload />
                  Upload screenshot
                </button>
              </div>
            </section>
            <input
              hidden
              type="file"
              aria-label="Appraisal screenshot"
              accept="image/*"
              ref={upload}
              onChange={(e) => {
                void processFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            {checking ? (
              <>
                <div className="dashboard">
                  <Profile entry={entry} saved={saved} edit={() => setDialog('edit')} save={save} />
                  <div className="leagues">
                    <label className="toggle league-toggle">
                      <input
                        type="checkbox"
                        checked={showEvolutions}
                        onChange={(e) => setShowEvolutions(e.target.checked)}
                      />
                      Show evolutions
                    </label>
                    {ranks.map(({ pokemon, form, result }, i) => (
                      <LeagueCard
                        key={result.cap}
                        pokemon={pokemon}
                        result={result}
                        pvpokeRank={pvpokeRanks[i]}
                        open={() => details(form, result)}
                      />
                    ))}
                    <Insight ranks={ranks} count={family.rows.length - 1} />
                  </div>
                </div>
                <EvolutionTable family={family} open={details} />
              </>
            ) : (
              <Collection
                items={collection}
                max={max}
                open={show}
                remove={remove}
                removeMany={(entries) => removeItems(entries)}
                clearAll={clearCollection}
                add={() => setPage('checker')}
              />
            )}
          </>
        )}
        <footer>
          <LockKeyhole size={14} />{' '}
          Screenshots and video are processed locally on your device.
        </footer>
      </main>
      {dialog && (
        <Dialog
          close={close}
          title={
            dialog === 'help'
              ? 'How it works'
              : dialog === 'settings'
                ? 'Ranking settings'
                : dialog === 'manual'
                  ? 'Manual entry'
                  : dialog === 'review'
                    ? 'Review appraisal'
                    : dialog === 'failure'
                      ? 'Unable to scan'
                      : dialog === 'edit'
                        ? 'Edit Pokémon'
                        : 'Rank details'
          }
        >
          {dialog === 'help' && <Help />}
          {dialog === 'settings' && (
            <Settings
              max={max}
              update={(n) => {
                setMax(n)
                persist('level', n)
              }}
            />
          )}
          {typeof dialog === 'object' && <Details entry={dialog.form} r={dialog.result} />}
          {(dialog === 'edit' || dialog === 'review' || dialog === 'manual') && (
            <Editor
              initial={dialog === 'edit' ? entry : dialog === 'review' ? pending : undefined}
              submit={show}
              review={dialog === 'review'}
            />
          )}
          {dialog === 'failure' && (
            <>
              <p>{scanError}</p>
              <div className="actions retry">
                <button className="button secondary" onClick={() => setDialog('manual')}>
                  Manual entry
                </button>
                <button className="button primary" onClick={() => upload.current?.click()}>
                  Try again
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
      {(drag || scanning) && (
        <div className="overlay" role="status">
          <div className="card">
            {scanning ? (
              <>
                <LoaderCircle className="spinner" />
                Reading appraisal…
              </>
            ) : (
              <>
                <CloudUpload />
                Drop your appraisal screenshot or video
              </>
            )}
          </div>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast.message}
          {toast.undo && (
            <button
              onClick={() => {
                toast.undo!()
                notify(undefined)
              }}
            >
              Undo
            </button>
          )}
          <button aria-label="Dismiss" onClick={() => notify(undefined)}>
            <X size={16} />
          </button>
        </div>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
