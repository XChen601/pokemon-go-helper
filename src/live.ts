import { byId, currentLevel, type Entry, type IVs } from './rank'
import type { Mask, Pixels } from './scan'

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

function sameInk(a?: Mask, b?: Mask) {
  if (!a || !b) return a === b
  if (a.width !== b.width || a.height !== b.height) return false
  let changed = 0,
    ink = 0
  for (let i = 0; i < a.data.length; i++) {
    if (a.data[i] !== b.data[i]) changed++
    if (!a.data[i] || !b.data[i]) ink++
  }
  // Tolerate a little video noise along the text edges. Measure it against
  // the ink alone so a single changed digit isn't lost in the white margins.
  return changed <= ink * 0.08
}

function sameBars(a: FrameSignature, b: FrameSignature) {
  // Rounded IVs can stay the same while the bars are still filling. Allow
  // about two pixels of edge noise on a 156-pixel track at detection size.
  const previous = a.fills
  if (previous && b.fills?.some((value, i) => Math.abs(value - previous[i]) > 0.22)) return false
  return a.ivs.every((v, i) => v === b.ivs[i])
}

function steadyPair(a: FrameSignature, b: FrameSignature) {
  // Less than one pixel of drift at detection size. Both readings must
  // also be near a whole tick so a moving bar cannot simply round down.
  const previous = a.fills
  if (!a.name || !a.cp || !previous || !b.fills) return false
  return b.fills.every(
    (value, i) =>
      Math.abs(value - previous[i]) < 0.08 &&
      Math.abs(value - b.ivs[i]) <= 0.22 &&
      Math.abs(previous[i] - a.ivs[i]) <= 0.22,
  )
}

// Keep a short run of matching samples. Only the best verified image needs
// to outlive a video callback, even when the user holds the same appraisal.
export class CaptureGate<T> {
  private samples: { frame: FrameSignature; time: number }[] = []
  private best?: { image: T; contrast: number }
  private captured = false
  private readonly enqueue: (image: T) => boolean

  constructor(enqueue: (image: T) => boolean) {
    this.enqueue = enqueue
  }

  // A still mirror might stop delivering frames. Also used when the user
  // pauses, stops sharing or swipes away before the selection window closes.
  commit() {
    if (!this.best) return this.captured ? 'captured' : 'checking'
    if (!this.enqueue(this.best.image)) return 'full'
    this.best = undefined
    this.captured = true
    return 'captured'
  }

  finish() {
    const result = this.commit()
    if (result !== 'full') {
      this.samples = []
      this.captured = false
    }
    return result
  }

  observe(frame: FrameSignature, time: number, snapshot: () => T | undefined) {
    const first = this.samples[0]
    const last = this.samples.at(-1)
    if (first && last) {
      const gap = time - last.time > 550
      const sameText = sameInk(first.frame.cp, frame.cp) && sameInk(first.frame.name, frame.name)
      if (gap || !sameText || !sameBars(first.frame, frame)) {
        // Continued motion under unchanged text invalidates a brief plateau.
        if (!gap && sameText && frame.name && frame.cp) {
          const rising = frame.ivs.every((value, i) => value >= first.frame.ivs[i])
          if (this.samples.length === 2 || rising) this.best = undefined
        }
        if (this.finish() === 'full') return 'full'
      } else if (this.captured) {
        last.time = time
        return 'captured'
      }
    }
    this.samples.push({ frame, time })
    if (this.samples.length > 4) this.samples.shift()
    const start = this.samples[0]
    const span = time - start.time
    const settled = this.samples.length >= 3 && span >= 60
    // A quick swipe may leave just two distinct frames. Require both text
    // regions, nearly stationary bars and fills near whole IV ticks.
    const short = this.samples.length === 2 && span >= 28 && steadyPair(start.frame, frame)
    if (!settled && !short) return this.best ? 'ready' : 'checking'

    const contrast = frame.contrast ?? 0
    if (!this.best || contrast > this.best.contrast) {
      const image = snapshot()
      if (image !== undefined) this.best = { image, contrast }
    }
    if (!this.best) {
      this.samples = []
      return 'checking'
    }
    if (settled && (this.samples.length >= 4 || span >= 100)) return this.commit()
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
  if (found && found.status === next.status) return records
  // Count distinct repeats and keep the original save in the history.
  if (found?.status === 'saved' && next.status === 'duplicate') {
    if (found.repeated) return records
    return records.map((item) => (item === found ? { ...item, repeated: true } : item))
  }
  return [next, ...records.filter((r) => r.key !== next.key)]
}
