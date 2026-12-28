import { fullFrame, isPortrait, StableReadings, type Crop, type Reading } from './live'
import { readBars, scanWidth } from './scan'
import { analyzePixels, phoneSnapshot } from './ocr'

export function captureWindow() {
  const options = {
    video: { frameRate: { ideal: 8, max: 12 } },
    audio: false,
    selfBrowserSurface: 'exclude',
    monitorTypeSurfaces: 'exclude',
  }
  return navigator.mediaDevices.getDisplayMedia(options)
}

export function stopCapture(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop())
}

export function captureError(e: unknown) {
  switch ((e as Error)?.name) {
    case 'AbortError':
    case 'NotAllowedError':
      return 'Nothing was shared. Select the AirDroid Cast tab or your mirror window and allow sharing.'
    case 'NotReadableError':
      return 'The window can’t be read. Keep the mirror open and check that screen sharing is allowed.'
    case 'InvalidStateError':
      return 'Bring this browser tab into focus and try sharing again.'
    default:
      return 'Couldn’t start capture. Open RankDex on localhost or HTTPS in desktop Chrome or Edge and try again.'
  }
}

function sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
}

// Keep only a small in-memory reference for entries that need correction.
// Skip the phone status bar and bottom dialogue on ordinary screenshots.
export function reviewImage(preview: HTMLCanvasElement) {
  const small = document.createElement('canvas')
  small.width = 225
  small.height = Math.round((preview.height * 0.8 * small.width) / preview.width)
  small
    .getContext('2d')!
    .drawImage(
      preview,
      0,
      preview.height * 0.06,
      preview.width,
      preview.height * 0.8,
      0,
      0,
      small.width,
      small.height,
    )
  return small.toDataURL('image/jpeg', 0.8)
}

export type ScanState = 'waiting' | 'checking' | 'crop' | 'ready' | 'muted'

type Options = {
  video: HTMLVideoElement
  preview: HTMLCanvasElement
  crop: Crop | null
  state: (state: ScanState) => void
  match: (read: Reading) => void
  error: (message: string) => void
}

// Serial sampling keeps the worker queue bounded. Discard the result of a
// pending recognition if the user paused, stopped, switched pages or recropped.
export function watchAppraisals({ video, preview, crop, state, match, error }: Options) {
  const probe = document.createElement('canvas')
  const ctx = preview.getContext('2d', { willReadFrequently: true })!
  const stable = new StableReadings()
  let stopped = false,
    timer = 0
  let resolution = '',
    area = fullFrame,
    sampleAgainAt = 0

  async function tick() {
    if (stopped) return
    try {
      const w = video.videoWidth,
        h = video.videoHeight
      const stream = video.srcObject as MediaStream | null
      const track = stream?.getVideoTracks()[0]
      if (!w || !h || video.readyState < 2 || !track || track.muted || track.readyState === 'ended') {
        stable.observe(null, performance.now())
        state('muted')
        return
      }
      const now = performance.now()
      const shape = w + 'x' + h
      if (resolution !== shape || now >= sampleAgainAt) {
        area = crop ?? phoneSnapshot(video, probe)
        sampleAgainAt = now + 1600
        resolution = shape
      }
      const portrait = isPortrait(area, w / h)
      const frameArea = portrait ? area : fullFrame
      const width = portrait ? scanWidth : Math.max(1, Math.round(Math.min(w, 1080, (1440 * w) / h)))
      const height = Math.max(1, Math.round((width * frameArea.height * h) / (frameArea.width * w)))
      sizeCanvas(preview, width, height)
      ctx.drawImage(
        video,
        frameArea.x * w,
        frameArea.y * h,
        frameArea.width * w,
        frameArea.height * h,
        0,
        0,
        width,
        height,
      )
      if (!portrait) {
        stable.observe(null, now)
        state('crop')
        return
      }
      const frame = ctx.getImageData(0, 0, width, height)
      const ivs = readBars(frame)
      if (!ivs) {
        stable.observe(null, now)
        state('waiting')
        return
      }
      const read = await analyzePixels(frame, ivs)
      if (stopped || track.muted || track.readyState !== 'live') return
      // Keep a good crop locked while swiping, even through neutral-colored backgrounds.
      if (read.cp) sampleAgainAt = performance.now() + 1600
      const result = stable.observe(read, performance.now())
      if (result === 'ready') match(read)
      state(result === 'held' ? 'ready' : result)
    } catch (e) {
      if (!stopped) {
        stopped = true
        error(e instanceof Error ? e.message : 'Capture failed. Try sharing the window again.')
      }
    } finally {
      if (!stopped) timer = window.setTimeout(tick, 270)
    }
  }

  void tick()
  return () => {
    stopped = true
    window.clearTimeout(timer)
  }
}
