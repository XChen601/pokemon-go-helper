import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  CopyCheck,
  Crop as CropIcon,
  LoaderCircle,
  Pause,
  Play,
  ScanLine,
  ScreenShare,
  ShieldCheck,
  Smartphone,
  Square,
  X,
} from 'lucide-react'
import {
  byId,
  entryKey,
  format,
  ivPercent,
  leagueNames,
  type Entry,
  type MaxLevel,
  type Result,
} from './rank'
import { bestByLeague, compareFamily } from './evolutions'
import { Dialog, Editor } from './Dialogs'
import { LeagueBadge, Portrait } from './Artwork'
import { reviewReason, upsertRecord, type Crop, type ScanRecord } from './live'
import type { CaptureQueue } from './liveQueue'
import {
  captureError,
  captureWindow,
  type Capture,
  stopCapture,
  watchAppraisals,
  type ScanState,
} from './liveCapture'
import { CropEditor } from './CropEditor'

const labels = { saved: 'Saved', duplicate: 'Already saved', review: 'Needs review' }
const Icon = { saved: CheckCircle2, duplicate: CopyCheck, review: CircleAlert }
const hints: Record<ScanState, string> = {
  muted: 'Waiting for the mirror. Keep the window open.',
  waiting: 'Show an appraisal with all three IV bars visible.',
  crop: 'Choose Adjust crop and frame the phone display.',
  checking: 'Checking appraisal…',
  ready: 'Frame buffered · Keep swiping',
  captured: 'Captured · Keep swiping',
  full: 'Queue full. Hold this Pokémon a moment.',
}

function Status({ item }: { item: ScanRecord }) {
  const Mark = Icon[item.status]
  return (
    <span className={'scan-badge ' + item.status}>
      <Mark size={15} />
      {labels[item.status]}
    </span>
  )
}

function ScanGuide() {
  return (
    <section className="card scan-guide">
      <h2>Connect your phone</h2>
      <ol>
        <li>
          <h3>Mirror your phone to this computer</h3>
          <p>
            Open{' '}
            <a href="https://webcast.airdroid.com/" target="_blank" rel="noreferrer">
              AirDroid Cast
            </a>{' '}
            in another tab of this browser and connect your phone. You can also use a separate mirror window.
          </p>
        </li>
        <li>
          <h3>Share the phone display</h3>
          <p>
            Select <b>Share tab or window</b> and choose the AirDroid Cast tab or your mirror window. Use
            Adjust crop if borders or controls remain.
          </p>
        </li>
        <li>
          <h3>Swipe through appraisals</h3>
          <p>
            Open Appraise in Pokémon GO. Swipe as the bars settle. RankDex picks a clear frame and saves
            verified scans in the background.
          </p>
        </li>
      </ol>
      <div className="auto-note">
        <ShieldCheck size={21} />
        <p>
          <b>Auto-save is on.</b> Verified scans go to your collection. Uncertain readings stay here for
          review.
        </p>
      </div>
    </section>
  )
}

function Standby() {
  return (
    <div className="standby" aria-hidden>
      <div className="mini-phone">
        <div className="mini-hero">
          <img src="/marowak.png" alt="" />
        </div>
        <div className="mini-panel">
          <i />
          <i />
          <i />
        </div>
        <div className="beam" />
      </div>
    </div>
  )
}

type Props = {
  max: MaxLevel
  records: ScanRecord[]
  setRecords: Dispatch<SetStateAction<ScanRecord[]>>
  last?: ScanRecord
  setLast: Dispatch<SetStateAction<ScanRecord | undefined>>
  queue: CaptureQueue
  processing: number
  save: (item: Entry) => ScanRecord['status']
  open: (item: Entry) => void
  details: (entry: Entry, result: Result) => void
  blocked: boolean
}
function Latest({
  item,
  max,
  details,
  review,
}: Pick<Props, 'max' | 'details'> & { item: ScanRecord; review: () => void }) {
  const { entry } = item
  const species = byId.get(entry.id)
  const ranks = useMemo(
    () => (item.status === 'review' ? [] : bestByLeague(compareFamily(entry, max), true)),
    [item, max, entry],
  )
  return (
    <div className="latest">
      <div className="latest-top">
        <h2>Latest scan</h2>
        <Status item={item} />
      </div>
      <div className="live-pokemon">
        {species ? <Portrait pokemon={species} /> : <ScanLine size={48} />}
        <div>
          <h2>{species?.name ?? 'Unknown Pokémon'}</h2>
          <p>
            {entry.cp ? 'CP ' + format(entry.cp) : 'CP unknown'} · {entry.ivs.join(' / ')}
          </p>
        </div>
        <div className="iv-total">
          <b>{ivPercent(entry.ivs)}</b>Overall IV
        </div>
      </div>
      {item.status === 'review' ? (
        <div className="fix-scan">
          <p>{item.reason}. Confirm these values before saving, or continue scanning and review later.</p>
          <button className="button secondary" onClick={review}>
            Review scan <ChevronRight />
          </button>
        </div>
      ) : (
        <>
          <h3>Best IV ranks including evolutions</h3>
          {ranks.map(({ result, pokemon, form }) => (
            <button className="live-rank" key={result.cap} onClick={() => details(form, result)}>
              <LeagueBadge cap={result.cap} />
              <div>
                <h3>{leagueNames[result.cap]}</h3>
                <span>
                  {pokemon.name}
                  {!result.overCap && (
                    <>
                      {' '}
                      · {format(result.cp)} CP · Lvl {result.level}
                    </>
                  )}
                </span>
              </div>
              <b>{result.overCap ? 'Over limit' : '#' + format(result.rank)}</b>
              <ChevronRight size={17} />
            </button>
          ))}
        </>
      )}
    </div>
  )
}

export function LiveScan({
  max,
  records,
  setRecords,
  last,
  setLast,
  queue,
  processing,
  save,
  open,
  details,
  blocked,
}: Props) {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [picking, setPicking] = useState(false)
  const [paused, setPaused] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  const [crop, setCrop] = useState<Crop | null>(null)
  const [error, setError] = useState('')
  const [state, setState] = useState<ScanState>('muted')
  const [review, setReview] = useState<ScanRecord>()
  const [onlyReview, setOnlyReview] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const connection = useRef<MediaStream | null>(null)
  const generation = useRef(0)
  const session = useRef({ lastSeen: '' })
  const waiting = records.filter((r) => r.status === 'review')
  const saved = records.filter((r) => r.status === 'saved').length
  const repeats = records.filter((r) => r.status === 'duplicate' || r.repeated).length
  const disabled = paused || blocked || !!review || adjusting
  const supported = !!navigator.mediaDevices?.getDisplayMedia
  const current = last ?? records[0]

  function stop() {
    generation.current++
    if (connection.current) stopCapture(connection.current)
    connection.current = null
    setStream(null)
    setPaused(false)
    setAdjusting(false)
    setPicking(false)
    setCrop(null)
    setState('muted')
    session.current = { lastSeen: '' }
  }

  useEffect(() => {
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      generation.current++
      if (connection.current) stopCapture(connection.current)
      connection.current = null
    }
  }, [])

  async function connect() {
    const token = ++generation.current
    setError('')
    setPicking(true)
    try {
      const next = await captureWindow()
      if (generation.current !== token) {
        stopCapture(next)
        return
      }
      connection.current = next
      const track = next.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') {
        stop()
        return
      }
      track.addEventListener(
        'ended',
        () => {
          if (connection.current === next) stop()
        },
        { once: true },
      )
      setStream(next)
      setPicking(false)
    } catch (e) {
      if (generation.current === token) {
        stop()
        setError(captureError(e))
      }
    }
  }

  useEffect(() => {
    if (!stream) return
    const el = video.current!
    el.srcObject = stream
    void el.play().catch((e) => {
      if (connection.current === stream) {
        stop()
        setError(captureError(e))
      }
    })
    return () => {
      el.srcObject = null
    }
  }, [stream])

  function record(item: ScanRecord) {
    setLast(item)
    setRecords((all) => upsertRecord(all, item))
  }
  const onCapture = useEffectEvent((capture: Capture, source: { lastSeen: string }) => {
    return queue.enqueue(capture, (read, preview) => {
      const entry = { id: read.id, ivs: read.ivs, cp: read.cp }
      const key = entryKey(entry)
      const reason = reviewReason(read)
      // Pausing or reviewing a scan restarts sampling on the same appraisal.
      // Don't put a dismissed or corrected reading straight back in the queue.
      const signature = key + '/' + (reason ?? '')
      if (source.lastSeen === signature) return
      source.lastSeen = signature
      const status = reason ? 'review' : save(entry)
      if (status === 'review') {
        record({
          entry,
          key,
          status,
          reason: reason ?? 'Browser storage unavailable',
          preview,
        })
      } else record({ entry, key, status })
    })
  })

  useEffect(() => {
    if (!stream || disabled) return
    // Cleanup can submit the last buffered frame after Stop has cleared
    // connection.current. Keep that result associated with its own session.
    const source = session.current
    return watchAppraisals({
      video: video.current!,
      preview: preview.current!,
      crop,
      state: setState,
      full: () => queue.full,
      enqueue: (capture) => onCapture(capture, source),
      error: (message) => {
        stop()
        setError(message)
      },
    })
  }, [stream, disabled, crop, queue])

  function resolve(item: ScanRecord, entry?: Entry) {
    if (entry) {
      const status = save(entry)
      if (status === 'review') return
      const result = { entry, status, key: entryKey(entry) }
      setRecords((all) =>
        upsertRecord(
          all.filter((r) => r.key !== item.key),
          result,
        ),
      )
      setLast(result)
    } else {
      setRecords((all) => all.filter((r) => r.key !== item.key))
      if (last === item || last?.key === item.key) setLast(undefined)
    }
    setReview(undefined)
  }

  return (
    <>
      <div className="intro live-intro">
        <div>
          <h1>Live scan</h1>
          <p>Swipe through appraisals to check IVs and save Pokémon automatically.</p>
        </div>
        <div className="actions">
          {stream ? (
            <>
              <button className="button secondary" disabled={adjusting} onClick={() => setPaused((p) => !p)}>
                {paused ? (
                  <>
                    <Play />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause />
                    Pause
                  </>
                )}
              </button>
              <button className="button primary" onClick={stop}>
                <Square fill="currentColor" />
                Stop sharing
              </button>
            </>
          ) : (
            <button className="button primary" disabled={!supported || picking} onClick={connect}>
              {picking ? (
                <>
                  <LoaderCircle className="spinner" />
                  Choosing source…
                </>
              ) : (
                <>
                  <ScreenShare />
                  Share tab or window
                </>
              )}
            </button>
          )}
        </div>
      </div>
      {(!supported || error) && (
        <p className="notice" role="alert">
          {!supported
            ? 'Screen sharing is unavailable here. Open RankDex in desktop Chrome or Edge on localhost or HTTPS.'
            : error}
        </p>
      )}
      <video ref={video} muted playsInline hidden />
      {adjusting && stream && video.current && (
        <CropEditor
          source={video.current}
          current={crop}
          cancel={() => setAdjusting(false)}
          apply={(area) => {
            setCrop(area)
            setAdjusting(false)
          }}
        />
      )}
      <div className="live-grid" hidden={adjusting}>
        <section className="card viewfinder">
          <div className="view-top">
            <span className={'signal ' + (stream && !disabled ? 'connected' : '')}>
              <i />
              {stream ? (disabled ? 'Paused' : 'Live') : 'Screen preview'}
            </span>
            {stream && (
              <button onClick={() => setAdjusting(true)} disabled={state === 'muted'}>
                <CropIcon size={15} /> Adjust crop
              </button>
            )}
          </div>
          {stream ? (
            <canvas ref={preview} className="video-preview" aria-label="Cropped phone display" />
          ) : (
            <Standby />
          )}
          <div className={'view-hint ' + (stream && !disabled ? state : '')} role="status">
            {stream && !disabled && state === 'checking' ? (
              <LoaderCircle size={17} className="spinner" />
            ) : stream && (state === 'ready' || state === 'captured') && !disabled ? (
              <Check size={17} />
            ) : stream && state === 'full' && !disabled ? (
              <CircleAlert size={17} />
            ) : (
              <Smartphone size={17} />
            )}
            {stream
              ? disabled
                ? 'Scanning paused. Mirror still shared.'
                : hints[state]
              : 'Waiting for a mirrored phone'}
          </div>
        </section>
        {current || stream || processing > 0 ? (
          <section className="card session">
            <div className="tallies">
              <div className={processing > 0 ? 'busy' : ''}>
                <b>{processing}</b>Processing
              </div>
              <div>
                <b>{saved}</b>Saved
              </div>
              <div>
                <b>{repeats}</b>Duplicates
              </div>
              <div>
                <b>{waiting.length}</b>To review
              </div>
            </div>
            {current ? (
              <Latest item={current} max={max} details={details} review={() => setReview(current)} />
            ) : (
              <div className="first-scan">
                <ScanLine size={38} />
                <h2>{processing ? 'Reading captured appraisals…' : 'Ready for your first appraisal'}</h2>
                <p>
                  {processing
                    ? 'Results will appear here as they finish.'
                    : 'Swipe as each set of IV bars settles. Scans save in the background.'}
                </p>
              </div>
            )}
            <div className="auto-note">
              <ShieldCheck size={20} />
              <p>
                {processing
                  ? 'Captured scans will finish even if you stop sharing. Keep RankDex open until processing reaches zero.'
                  : stream
                    ? 'Auto-save is on. Matches with the same form, CP and IVs are skipped.'
                    : 'Share your mirror again to continue. Your saved Pokémon are in Collection.'}
              </p>
            </div>
          </section>
        ) : (
          <ScanGuide />
        )}
      </div>
      {records.length > 0 && (
        <section className="card scan-history">
          <div className="latest-top">
            <h2>Scan history</h2>
            <label className="toggle">
              <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} />
              To review ({waiting.length})
            </label>
          </div>
          <p>
            History lasts until reload.{' '}
            {stream
              ? 'Opening a saved Pokémon stops sharing.'
              : 'Select a Pokémon for all ranks and evolutions.'}
          </p>
          {onlyReview && !waiting.length && <p className="nothing">All scans reviewed.</p>}
          {(onlyReview ? waiting : records).map((r) => {
            const pokemon = byId.get(r.entry.id)
            return (
              <div className="scan-row" key={r.key}>
                <button onClick={() => (r.status === 'review' ? setReview(r) : open(r.entry))}>
                  {pokemon ? <Portrait pokemon={pokemon} /> : <CircleAlert size={25} />}
                  <div>
                    <h3>{pokemon?.name ?? 'Unknown Pokémon'}</h3>
                    <p>
                      {r.entry.cp ? 'CP ' + format(r.entry.cp) : 'CP unknown'} · {r.entry.ivs.join(' / ')} ·{' '}
                      {ivPercent(r.entry.ivs)}
                    </p>
                  </div>
                  <Status item={r} />
                  <ArrowUpRight size={16} />
                </button>
                {r.status === 'review' && (
                  <button className="round" aria-label="Dismiss scan" onClick={() => resolve(r)}>
                    <X size={17} />
                  </button>
                )}
              </div>
            )
          })}
        </section>
      )}
      {review && (
        <Dialog title="Review scan" close={() => setReview(undefined)}>
          <div className="review-proof">
            {review.preview && <img src={review.preview} alt="Appraisal for review" />}
            <p>
              <b>{review.reason}</b>
              <br />
              Check the form, CP and bars. Only the confirmed values will be saved.
            </p>
          </div>
          <Editor
            initial={review.entry}
            submit={(entry) => resolve(review, entry)}
            review={false}
            submitText="Save to collection"
          />
        </Dialog>
      )}
    </>
  )
}
