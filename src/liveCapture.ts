import { fullFrame, isPortrait, CaptureGate, RecordingPanels, nearTicks, type Crop, type ScanSession } from './live'
import { measureBars, scanWidth, textMasks } from './scan'
import { phoneSnapshot, warmOCR } from './ocr'
import type { IVs } from './rank'

const captureFPS = 30
const detectionWidth = scanWidth / 2

export function captureWindow() {
  const options = {
    video: { frameRate: { ideal: captureFPS, max: captureFPS } },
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
export function reviewImage(frame: ImageData) {
  // The snapshot canvas is reused while OCR runs. Reconstruct only the
  // specific frame that needs review, after the result is known.
  const preview = document.createElement('canvas')
  sizeCanvas(preview, frame.width, frame.height)
  preview.getContext('2d')!.putImageData(frame, 0, 0)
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

export type ScanState = 'waiting' | 'checking' | 'ready' | 'crop' | 'captured' | 'muted' | 'full'
export type Capture = { frame: ImageData; ivs: IVs }

type Options = {
  video: HTMLVideoElement
  preview: HTMLCanvasElement
  crop: Crop | null
  session?: ScanSession
  state: (state: ScanState) => void
  full?: () => boolean
  enqueue: (capture: Capture) => boolean
  error: (message: string) => void
}

// Count delivered video frames, so a slow mirror can't pass confirmation
// just because a timer sampled the same frame several times.
export function watchVideoFrames(video: HTMLVideoElement, sample: (time: number) => void) {
  if (typeof video.requestVideoFrameCallback === 'function') {
    let handle = video.requestVideoFrameCallback(next)
    function next(_now: number, metadata: VideoFrameCallbackMetadata) {
      handle = video.requestVideoFrameCallback(next)
      sample(metadata.mediaTime * 1000)
    }
    return () => video.cancelVideoFrameCallback(handle)
  }

  let previous = -1
  const timer = window.setInterval(() => {
    const frame = video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime
    if (frame === previous) return
    previous = frame
    sample(video.currentTime * 1000)
  }, 1000 / captureFPS)
  return () => window.clearInterval(timer)
}

export function watchAppraisals({ video, preview, crop, session, state, full, enqueue, error }: Options) {
  const probe = document.createElement('canvas')
  const ctx = preview.getContext('2d', { willReadFrequently: true })!
  const snapshot = document.createElement('canvas')
  const snapshotCtx = snapshot.getContext('2d', { willReadFrequently: true })!
  const gate = new CaptureGate(enqueue, session)
  let idle: ReturnType<typeof setTimeout> | undefined
  const stream = video.srcObject as MediaStream | null
  const track = stream?.getVideoTracks()[0]
  const panels = stream ? undefined : new RecordingPanels()
  let resolution = '',
    area = fullFrame,
    sampleAgainAt = 0

  function finish() {
    clearTimeout(idle)
    idle = undefined
    return gate.finish()
  }

  function muted() {
    state(finish() === 'full' ? 'full' : 'muted')
  }

  function tick(now: number) {
    try {
      const w = video.videoWidth,
        h = video.videoHeight
      // Local recordings have a blob URL instead of a shared MediaStream.
      if (!w || !h || video.readyState < 2 || (stream && (!track || track.muted || track.readyState === 'ended'))) {
        muted()
        return
      }
      const shape = w + 'x' + h
      if (resolution !== shape) finish()
      if (resolution !== shape || now >= sampleAgainAt) {
        // A gray game background can look like a window border. Native
        // portrait recordings already contain the whole phone display.
        area = crop ?? (panels && isPortrait(fullFrame, w / h) ? fullFrame : phoneSnapshot(video, probe))
        sampleAgainAt = now + 100
        resolution = shape
      }
      const portrait = isPortrait(area, w / h)
      const frameArea = portrait ? area : fullFrame
      const sourceWidth = frameArea.width * w
      const sourceHeight = frameArea.height * h
      function draw(context: CanvasRenderingContext2D, width: number) {
        const height = Math.max(1, Math.round((width * sourceHeight) / sourceWidth))
        sizeCanvas(context.canvas, width, height)
        context.drawImage(video, frameArea.x * w, frameArea.y * h, sourceWidth, sourceHeight, 0, 0, width, height)
      }
      draw(ctx, portrait ? detectionWidth : Math.max(1, Math.round(Math.min(w, 1080, (1440 * w) / h))))
      if (!portrait) {
        state(finish() === 'full' ? 'full' : 'crop')
        return
      }
      if (full?.()) {
        state('full')
        return
      }
      const frame = ctx.getImageData(0, 0, preview.width, preview.height)
      const bars = measureBars(frame)
      if (!bars) {
        // Don't flush a partial animation on a single bad video frame.
        // A buffered image still has its idle timer if the stream stalls.
        state('waiting')
        return
      }
      const measured = { ...bars, ...textMasks(frame) }
      const signature = panels ? panels.observe(measured, now) : measured
      if (!signature) {
        state('waiting')
        return
      }
      if (signature.cp) sampleAgainAt = now + 400
      const status = gate.observe(signature, now, () => {
        // Read the same video frame at OCR resolution only after it settles.
        // Never upscale the small detection canvas or queue its moving pixels.
        draw(snapshotCtx, scanWidth)
        const pixels = snapshotCtx.getImageData(0, 0, snapshot.width, snapshot.height)
        const confirmed = measureBars(pixels)
        if (!confirmed || !nearTicks(confirmed) || confirmed.ivs.some((v, i) => v !== bars.ivs[i])) return
        return { frame: pixels, ivs: confirmed.ivs }
      })
      clearTimeout(idle)
      idle = status === 'ready' ? setTimeout(() => state(gate.commit()), 120) : undefined
      state(full?.() && status !== 'captured' ? 'full' : status)
    } catch (e) {
      stop()
      error(e instanceof Error ? e.message : 'Capture failed. Try sharing the window again.')
    }
  }

  warmOCR()
  track?.addEventListener('mute', muted)
  const cancel = watchVideoFrames(video, tick)
  function stop() {
    cancel()
    track?.removeEventListener('mute', muted)
    finish()
  }
  return stop
}
