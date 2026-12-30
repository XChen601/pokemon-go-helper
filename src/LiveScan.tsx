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
  FileVideo,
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
import { ScanSession, upsertRecord, type Crop, type ScanRecord } from './live'
import { maxPending, type CaptureQueue } from './liveQueue'
import { openRecording, videoTime, type Playback } from './recording'
import {
  captureError,
  captureWindow,
  type Capture,
  reviewImage,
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

const videoHints: Record<ScanState, string> = {
  ...hints,
  muted: 'Opening recording…',
  waiting: 'Looking for appraisal bars…',
  ready: 'Frame buffered',
  captured: 'Appraisal captured',
  full: 'Waiting for recognition…',
}

export function VideoUpload({ select, disabled }: { select: (file: File) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        className="button secondary"
        disabled={disabled}
        title="Scan a recording and automatically save verified Pokémon"
        onClick={() => input.current?.click()}
      >
        <FileVideo /> Upload video
      </button>
      <input
        hidden
        ref={input}
        type="file"
        aria-label="Appraisal video"
        accept="video/*,.mp4,.mov,.m4v,.webm"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) select(file)
        }}
      />
    </>
  )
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
      <h2>Scan a recording</h2>
      <p className="recording-guide">
        Record the full portrait screen in Appraise. Let each set of bars settle before swiping.
        Choose <b>Upload video</b> to scan the recording on this device.
      </p>
      <h2>Or connect your phone</h2>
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
  recording?: File
  uploadVideo: (file: File) => void
  closeVideo: () => void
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
  recording,
  uploadVideo,
  closeVideo,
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
  const [playback, setPlayback] = useState<Playback>({ elapsed: 0 })
  const [finished, setFinished] = useState(false)
  const [capturedVideo, setCapturedVideo] = useState(false)
  const [review, setReview] = useState<ScanRecord>()
  const [onlyReview, setOnlyReview] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const connection = useRef<MediaStream | null>(null)
  const player = useRef<ReturnType<typeof openRecording> | null>(null)
  const generation = useRef(0)
  const session = useRef(new ScanSession())
  const waiting = records.filter((r) => r.status === 'review')
  const saved = records.filter((r) => r.status === 'saved').length
  const repeats = records.filter((r) => r.status === 'duplicate' || r.repeated).length
  const active = !!(stream || recording)
  const catchingUp = !!recording && processing >= maxPending
  const disabled = paused || blocked || !!review || adjusting || catchingUp
  const supported = !!navigator.mediaDevices?.getDisplayMedia
  const current = last ?? records[0]

  function stop() {
    generation.current++
    if (recording) closeVideo()
    if (connection.current) stopCapture(connection.current)
    connection.current = null
    setStream(null)
    setPaused(false)
    setAdjusting(false)
    setPicking(false)
    setCrop(null)
    setState('muted')
    session.current = new ScanSession()
  }

  const onPageHide = useEffectEvent(stop)
  useEffect(() => {
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      generation.current++
      if (connection.current) stopCapture(connection.current)
      connection.current = null
    }
  }, [])

  async function connect() {
    const token = ++generation.current
    setError('')
    setFinished(false)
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

  const finishVideo = useEffectEvent((message?: string) => {
    stop()
    if (message) setError(message)
    else setFinished(true)
  })

  useEffect(() => {
    if (!recording) return
    setFinished(false)
    setCapturedVideo(false)
    setError('')
    setPlayback({ elapsed: 0 })
    player.current = openRecording(video.current!, recording, setPlayback, finishVideo)
    return () => {
      player.current?.dispose()
      player.current = null
    }
  }, [recording])

  const onCapture = useEffectEvent((capture: Capture, source: ScanSession) => {
    return queue.enqueue(capture, (read) => {
      const item = source.result(read, save, () => reviewImage(capture.frame))
      if (!item) return
      setLast(item)
      setRecords((all) => upsertRecord(all, item))
    })
  })

  useEffect(() => {
    if ((!stream && !recording) || disabled) return
    // Cleanup can submit the last buffered frame after Stop has cleared
    // connection.current. Keep that result associated with its own session.
    const source = session.current
    return watchAppraisals({
      video: video.current!,
      preview: preview.current!,
      crop,
      session: source,
      state: setState,
      full: () => queue.full,
      enqueue: (capture) => {
        const accepted = onCapture(capture, source)
        if (recording && accepted) setCapturedVideo(true)
        return accepted
      },
      error: (message) => {
        stop()
        setError(message)
      },
    })
  }, [stream, recording, disabled, crop, queue])

  // Attach the frame observer before playing, including after a pause.
  useEffect(() => {
    player.current?.setPaused(disabled)
  }, [recording, disabled])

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

  function scanHint() {
    if (!active) return 'Choose a recording or share your screen'
    if (recording) {
      if (paused) return 'Video paused'
      return videoHints[catchingUp ? 'full' : state]
    }
    return disabled ? 'Scanning paused. Mirror still shared.' : hints[state]
  }

  return (
    <>
      <div className="intro live-intro">
        <div>
          <h1>{recording ? 'Video scan' : 'Live scan'}</h1>
          <p>
            {recording
              ? 'Keep this page open. Verified appraisals save to your collection automatically.'
              : 'Scan a recording or mirror your phone to save Pokémon automatically.'}
          </p>
        </div>
        <div className="actions">
          {active ? (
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
                {recording ? 'Stop scan' : 'Stop sharing'}
              </button>
            </>
          ) : (
            <>
              <VideoUpload select={uploadVideo} disabled={picking} />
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
            </>
          )}
        </div>
      </div>
      {(error || (!supported && !active && !finished)) && (
        <p className="notice" role="alert">
          {error || 'You can upload a video here. For screen sharing, use desktop Chrome or Edge on localhost or HTTPS.'}
        </p>
      )}
      {finished && (
        <p className={'notice' + (capturedVideo ? ' video-done' : '')} role="status">
          {!capturedVideo
            ? 'No stable appraisals found. Try a full portrait recording with the name, CP and all three bars visible. Let the bars settle before swiping.'
            : processing
              ? 'Video finished. Reading the remaining appraisals…'
              : 'Video scan complete. Check Scan history for results and any readings that need review.'}
        </p>
      )}
      <video ref={video} muted playsInline hidden />
      {adjusting && active && video.current && (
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
            <span className={'signal ' + (active && !disabled ? 'connected' : '')}>
              <i />
              {active ? (disabled ? 'Paused' : recording ? 'Scanning video' : 'Live') : 'Screen preview'}
            </span>
            {active && (
              <button onClick={() => setAdjusting(true)} disabled={state === 'muted'}>
                <CropIcon size={15} /> Adjust crop
              </button>
            )}
          </div>
          {active ? (
            <canvas ref={preview} className="video-preview" aria-label="Cropped phone display" />
          ) : (
            <Standby />
          )}
          <div className={'view-hint ' + (active && !disabled ? state : '')} role="status">
            {active && !disabled && state === 'checking' ? (
              <LoaderCircle size={17} className="spinner" />
            ) : active && (state === 'ready' || state === 'captured') && !disabled ? (
              <Check size={17} />
            ) : active && state === 'full' && !disabled ? (
              <CircleAlert size={17} />
            ) : (
              <Smartphone size={17} />
            )}
            {scanHint()}
          </div>
          {recording && (
            <div className="recording-progress">
              <span title={recording.name}>{recording.name}</span>
              <time>
                {videoTime(playback.elapsed)}
                {playback.duration && ' / ' + videoTime(playback.duration)}
              </time>
              <progress
                aria-label="Video scan progress"
                max={playback.duration}
                value={playback.duration ? playback.elapsed : undefined}
              />
            </div>
          )}
        </section>
        {current || active || processing > 0 ? (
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
                    : recording
                      ? 'Looking for a clear view of the name, CP and all three IV bars.'
                      : 'Swipe as each set of IV bars settles. Scans save in the background.'}
                </p>
              </div>
            )}
            <div className="auto-note">
              <ShieldCheck size={20} />
              <p>
                {processing
                  ? 'Captured scans will finish even if you stop. Keep RankDex open until processing reaches zero.'
                  : active
                    ? 'Auto-save is on. Matches with the same form, CP and IVs are skipped.'
                    : 'Your saved Pokémon are in Collection. Upload another video or share your screen to continue.'}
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
            {active
              ? 'Opening a saved Pokémon stops the scan.'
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
