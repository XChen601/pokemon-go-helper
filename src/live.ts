import { byId, currentLevel, entryKey, type Entry, type IVs } from './rank'
import { maxPending } from './liveQueue'
import { equalMasks, type Mask, type Pixels } from './scan'

// Fractions of the shared window, so a resize doesn't invalidate a manual crop.
export type Crop = { x: number; y: number; width: number; height: number }
export const fullFrame: Crop = { x: 0, y: 0, width: 1, height: 1 }

export function isPortrait(area: Crop, aspect: number) {
  const ratio = area.height / (aspect * area.width)
  return area.width > 0 && area.height > 0 && ratio >= 1.15 && ratio <= 3
}

export function detectPhone({ data, width: w, height: h }: Pixels): Crop {
  // The picture varies considerably from top to bottom in each phone column.
  // Solid pillarboxes and small window borders don't.
  function content(x: number) {
    let low = 255,
      high = 0
    for (let i = 4; i < 18; i++) {
      const p = 4 * (w * Math.floor((h * i) / 20) + x)
      const brightness = (data[p] + data[p + 1] + data[p + 2]) / 3
      low = Math.min(low, brightness)
      high = Math.max(high, brightness)
    }
    return high - low > 46
  }
  // AirDroid's floating controls and logos also contain varying pixels. Keep
  // the widest continuous picture, bridging small gaps inside the phone only.
  let left = 0,
    right = 0,
    start = 0,
    last = -1
  const gap = Math.max(2, Math.round(h * 0.012))
  for (let x = 0; x < w; x++) {
    if (!content(x)) continue
    if (last < 0 || x - last > gap) start = x
    last = x
    if (x - start + 1 > right - left) {
      left = start
      right = x + 1
    }
  }
  if (right - left < h * 0.3 || right - left > h * 0.9) return fullFrame
  if (left < w * 0.006) left = 0
  if (right > w * 0.994) right = w

  // Skip neutral title bars, retaining a colored game background and status bar.
  function border(y: number) {
    let colored = 0
    for (let i = 1; i <= 16; i++) {
      const p = 4 * (w * y + Math.floor(left + ((right - left) * i) / 17))
      const [r, g, b] = [data[p], data[p + 1], data[p + 2]]
      if (Math.max(r, g, b) - Math.min(r, g, b) > 18) colored++
    }
    return colored < 4
  }
  let top = 0,
    bottom = h
  while (top < h * 0.24 && border(top)) top++
  while (bottom > h * 0.76 && border(bottom - 1)) bottom--
  // Bright or dark in-game backgrounds can be neutral too. Don't trim deeply.
  if (top >= h * 0.24 || top < h * 0.008) top = 0
  if (bottom <= h * 0.76 || bottom > h * 0.992) bottom = h
  const area = { x: left / w, y: top / h, width: (right - left) / w, height: (bottom - top) / h }
  return isPortrait(area, w / h) ? area : fullFrame
}

export type Reading = Entry & { review: boolean }

export function reviewReason(read: Reading): string | undefined {
  const form = byId.get(read.id)
  if (!form) return 'Confirm the Pokémon'
  if (!read.cp) return 'Check the CP'
  if (!currentLevel(form, read)) return 'CP and IVs don’t match'
  if (read.review) return 'Confirm the form'
}

export type FrameSignature = {
  ivs: IVs
  fills?: number[]
  name?: Mask
  cp?: Mask
  contrast?: number
}

// During a swipe the card continues to slide for several frames after
// the IVs settle. Use one label for that visit to the center of the screen.
// The actual image (including its text) is still chosen at OCR resolution.
export class RecordingPanels {
  private label?: FrameSignature
  private centered?: FrameSignature
  private lastCentered = -Infinity

  observe(frame: FrameSignature & { offset?: number }, time: number): FrameSignature | undefined {
    const { offset, name, cp } = frame
    if (offset === undefined || Math.abs(offset) > 0.03) {
      this.label = undefined
      // Ignore the partial labels between two cards. Fall back to normal
      // text matching on layouts without a full green HP line.
      if (offset !== undefined || time - this.lastCentered < 250) return
      return frame
    }
    // An edit or a dropped swipe can put a different card in the center
    // with no intervening frames. Keep checking the shapes of both labels.
    const stationary = Math.abs(offset) <= 0.004
    const reference = this.centered
    if (
      !this.label || time - this.lastCentered > 250 || !this.label.cp || !cp ||
      (stationary && reference && (!similarInk(reference.name, name) || !similarInk(reference.cp, cp)))
    ) {
      this.label = frame
      this.centered = undefined
    }
    if (stationary) this.centered = frame
    this.lastCentered = time
    return {
      ...frame,
      name: this.label?.name ?? name,
      cp: this.label?.cp,
      contrast: (frame.contrast ?? 0) - Math.abs(offset) * 1000,
    }
  }
}

// Align small translations of the whole label without allowing individual
// digits to move independently. Ignore the white margins.
function inkCenter({ width, data }: Mask) {
  let x = 0, y = 0, n = 0
  for (let i = 0; i < data.length; i++) {
    if (data[i]) continue
    x += i % width
    y += Math.floor(i / width)
    n++
  }
  return n ? { x: x / n, y: y / n } : { x: 0, y: 0 }
}

function alignedInk(a: Mask, b: Mask, dx: number, dy: number, digits: boolean, tolerance = 0.08) {
  const end = Math.max(a.width, b.width - dx)
  const bottom = Math.max(a.height, b.height - dy)
  const stripe = Math.max(1, Math.round(a.height * 0.4))
  let changed = 0, ink = 0, localChanged = 0, localInk = 0
  for (let x = Math.min(0, -dx); x < end; x++) {
    for (let y = Math.min(0, -dy); y < bottom; y++) {
      const left = x >= 0 && x < a.width && a.data[y * a.width + x] === 0
      const right = x + dx >= 0 && x + dx < b.width && b.data[(y + dy) * b.width + x + dx] === 0
      if (left || right) ink++
      if (left !== right) changed++
    }
    // A changed digit can be less than 8% of a four-digit CP.
    if (digits && ((x + 1) % stripe === 0 || x === end - 1)) {
      if (changed - localChanged > Math.max(3, (ink - localInk) * 0.16)) return false
      localInk = ink
      localChanged = changed
    }
  }
  return changed <= ink * tolerance
}

// Only compare stationary labels this way. The right edge of each crop
// is fixed, but a change in the leftmost white pixel can resize a CP mask.
// One pixel of resampling jitter can move an entire thin stroke.
function similarInk(a?: Mask, b?: Mask) {
  if (a === b) return true
  if (!a || !b || a.height !== b.height) return false
  if (equalMasks(a, b)) return true
  const shift = b.width - a.width
  for (const dy of [0, -1, 1]) {
    for (const dx of [shift, shift - 1, shift + 1]) {
      if (alignedInk(a, b, dx, dy, false, 0.35)) return true
    }
  }
  return false
}

function sameInk(a?: Mask, b?: Mask, digits = false) {
  if (a === b) return true
  if (!a || !b || Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2) return false
  if (equalMasks(a, b) || alignedInk(a, b, 0, 0, digits)) return true
  const from = inkCenter(a), to = inkCenter(b)
  const dx = Math.round(to.x - from.x), dy = Math.round(to.y - from.y)
  return (dx !== 0 || dy !== 0) && Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && alignedInk(a, b, dx, dy, digits)
}

function sameText(a: FrameSignature, b: FrameSignature) {
  return sameInk(a.cp, b.cp, true) && sameInk(a.name, b.name)
}

function lostText(previous: FrameSignature, next: FrameSignature) {
  return (
    ((!!previous.name && !next.name) || (!!previous.cp && !next.cp)) &&
    (!next.cp || sameInk(previous.cp, next.cp, true)) &&
    (!next.name || sameInk(previous.name, next.name))
  )
}

function sameIVs(a: FrameSignature, b: FrameSignature) {
  return a.ivs.every((value, i) => value === b.ivs[i])
}

export function nearTicks({ ivs, fills }: FrameSignature) {
  // White dividers can hide the last few colored pixels at 5 and 10.
  // Allow a slightly shorter fill there, never an overshoot.
  return !fills || fills.every((value, i) => {
    const tick = ivs[i]
    const divider = (tick === 5 || tick === 10) && value < tick
    return Math.abs(value - tick) <= (divider ? 0.27 : 0.22)
  })
}

function stableFills(a: FrameSignature, b: FrameSignature, tolerance: number) {
  const previous = a.fills
  return !previous || !b.fills || b.fills.every((value, i) => Math.abs(value - previous[i]) < tolerance)
}

// Accepted frames stay locked across detector dropouts and pause/resume.
// The queue runs in order, so the most recent maxPending acceptances include
// every outstanding job. Keep only their small masks, never the video pixels.
export class ScanSession {
  private readonly recent: FrameSignature[] = []
  private held?: FrameSignature
  private lastVerified = ''
  private lastReview = ''

  remember(frame: FrameSignature) {
    this.held = frame
    this.recent.unshift(frame)
    if (this.recent.length > maxPending) this.recent.pop()
  }

  captured(frame: FrameSignature) {
    // Backtracking can make any pending image the current screen. Keep the
    // acceptance order intact so a revisit can't evict a pending capture.
    const match = this.recent.find((prior) => sameIVs(prior, frame) && sameText(prior, frame))
    if (match) {
      this.held = match
      return true
    }
    // A newly readable region can improve an earlier review.
    return this.held && sameIVs(this.held, frame) && lostText(this.held, frame)
  }

  onlyBarsChanged(frame: FrameSignature) {
    const previous = this.held
    return !!(previous?.cp && previous.name && (sameText(previous, frame) || lostText(previous, frame)))
  }

  // An uncertain read between two good ones must not turn the second into
  // a duplicate notification or replace an already verified history row.
  result(read: Reading, save: (entry: Entry) => RecordStatus, preview: () => string): ScanRecord | undefined {
    const entry = { id: read.id, cp: read.cp, ivs: read.ivs }
    const key = entryKey(entry)
    const reason = reviewReason(read)
    if (key === this.lastVerified || (reason && key === this.lastReview)) return
    const status = reason ? 'review' : save(entry)
    if (status === 'review') {
      this.lastReview = key
      return { entry, key, status, reason: reason ?? 'Browser storage unavailable', preview: preview() }
    }
    this.lastVerified = key
    this.lastReview = ''
    return { entry, key, status }
  }
}

type Candidate<T> = {
  frame: FrameSignature
  start: number
  last: number
  count: number
  onlyBarsChanged: boolean
  best?: { image: T; contrast: number }
}

const settleMs = 150

export class CaptureGate<T> {
  private candidate?: Candidate<T>
  private readonly enqueue: (image: T) => boolean
  private readonly session: ScanSession

  constructor(enqueue: (image: T) => boolean, session = new ScanSession()) {
    this.enqueue = enqueue
    this.session = session
  }

  // A stopped mirror can leave a verified pair as the last available image.
  commit() {
    const current = this.candidate
    if (!current?.best) return 'checking'
    if (!this.enqueue(current.best.image)) return 'full'
    this.session.remember(current.frame)
    this.candidate = undefined
    return 'captured'
  }

  finish() {
    const result = this.commit()
    if (result !== 'full') this.candidate = undefined
    return result
  }

  observe(frame: FrameSignature, time: number, snapshot: () => T | undefined) {
    const prior = this.candidate
    if (prior) {
      const gap = time - prior.last > 550
      const same = sameText(prior.frame, frame)
      const stable = sameIVs(prior.frame, frame) && stableFills(prior.frame, frame, 0.14)
      // An occlusion can coincide with a bar change. Wait for the next
      // readable label to tell a resumed animation from an actual swipe.
      if (!gap && (stable || time - prior.last < settleMs) && lostText(prior.frame, frame)) {
        return prior.best ? 'ready' : 'checking'
      }
      if (gap || !same || !stable || !nearTicks(frame)) {
        // A plateau or the previous Pokémon's bars can pass both resolution
        // checks. Replace a conflicting, uncommitted reading under the same
        // label. Prefer the clearer image if missing text has just returned.
        const moving = same && frame.cp && frame.name
        if (!gap && (moving || lostText(frame, prior.frame))) this.candidate = undefined
        else if (this.finish() === 'full') return 'full'
      }
    }
    if (!this.candidate) {
      if (this.session.captured(frame)) return 'captured'
      if (!nearTicks(frame)) return 'checking'
      this.candidate = {
        frame,
        start: time,
        last: time,
        count: 1,
        onlyBarsChanged: this.session.onlyBarsChanged(frame),
      }
      return 'checking'
    }
    const current = this.candidate
    if (time <= current.last) return current.best ? 'ready' : 'checking'
    current.last = time
    current.count++
    const span = time - current.start
    const settled = current.count >= 3 && span >= 60
    // Wait for sustained evidence when only the bars change. During swipes
    // the old label sometimes persists while the next set of bars appears.
    if (current.onlyBarsChanged && span < settleMs) return 'checking'
    const pair =
      current.count === 2 && span >= 28 && frame.cp && frame.name &&
      frame.fills && current.frame.fills && stableFills(current.frame, frame, 0.08)
    if (!settled && !pair) return current.best ? 'ready' : 'checking'

    const contrast = frame.contrast ?? 0
    if (!current.best || contrast > current.best.contrast) {
      const image = snapshot()
      if (image !== undefined) current.best = { image, contrast }
    }
    if (!current.best) {
      this.candidate = undefined
      return 'checking'
    }
    // Give a held animation time to resume. A swipe can still submit the
    // buffered image immediately, even after just two good video frames.
    if (settled && span >= settleMs) return this.commit()
    return 'ready'
  }
}

export type RecordStatus = 'saved' | 'duplicate' | 'review'
export type ScanRecord = {
  key: string
  entry: Entry
  status: RecordStatus
  repeated?: boolean
  reason?: string
  preview?: string
}

export function upsertRecord(records: ScanRecord[], next: ScanRecord) {
  const found = records.find((r) => r.key === next.key)
  if (found && (found.status === next.status || next.status === 'review')) return records
  // Count distinct repeats and keep the original save in the history.
  if (found?.status === 'saved' && next.status === 'duplicate') {
    if (found.repeated) return records
    return records.map((item) => (item === found ? { ...item, repeated: true } : item))
  }
  return [next, ...records.filter((r) => r.key !== next.key)]
}
