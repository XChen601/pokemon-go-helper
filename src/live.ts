import { byId, currentLevel, entryKey, type Entry } from './rank'
import type { Pixels } from './scan'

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

// Require agreement across complete readings, not just the three bars. A swipe
// can change the name before the IV animation catches up, or retain the same IVs.
export class StableReadings {
  private key = ''
  private count = 0
  private first = 0
  private last = 0
  private reported = false

  observe(read: Reading | null, time: number) {
    if (!read) {
      this.key = ''
      return 'waiting'
    }
    const key = entryKey(read) + '/' + read.review
    if (key !== this.key || time - this.last > 1800) {
      this.key = key
      this.first = time
      this.count = 0
      this.reported = false
    }
    this.last = time
    if (this.reported) return 'held'
    this.count++
    if (this.count < 3 || time - this.first < 500) return 'checking'
    this.reported = true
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
