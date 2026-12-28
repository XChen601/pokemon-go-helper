import assert from 'node:assert/strict'
import test from 'node:test'
import { entryKey, ivPercent, type Entry } from '../src/rank'
import {
  detectPhone,
  fullFrame,
  isPortrait,
  reviewReason,
  CaptureGate,
  type FrameSignature,
  upsertRecord,
  type Reading,
  type ScanRecord,
} from '../src/live'
import { captureError, stopCapture, watchVideoFrames } from '../src/liveCapture'
import { CaptureQueue, maxPending } from '../src/liveQueue'

const marowakEntry: Entry = { id: 'marowak_alolan', cp: 776, ivs: [13, 15, 15] }
const marowak: Reading = { ...marowakEntry, review: false }

const mask = (points: number) => ({ width: 40, height: 2, data: new Uint8ClampedArray(80).fill(255, points) })
const frame: FrameSignature = { ivs: marowak.ivs, name: mask(25), cp: mask(20) }

test('three stable samples buffer once even with small text noise and a long hold', () => {
  let count = 0
  const guard = new CaptureGate<boolean>(() => {
    count++
    return true
  })
  for (const time of [0, 33]) assert.equal(guard.observe(frame, time, () => true), 'checking')
  assert.equal(guard.observe({ ...frame, cp: mask(21) }, 67, () => true), 'ready')
  for (let time = 100; time < 2000; time += 33) {
    assert.equal(guard.observe(frame, time, () => true), 'captured')
  }
  guard.finish()
  assert.equal(count, 1)
})

test('a burst under 60 ms or bars still filling within one rounded IV cannot pass', () => {
  const gate = new CaptureGate<boolean>(() => true)
  const sample = (time: number, fill: number) =>
    gate.observe({ ...frame, fills: [fill, 15, 15] }, time, () => true)
  for (const t of [0, 30, 59]) assert.equal(sample(t, 12.6), 'checking')
  assert.equal(sample(67, 12.9), 'checking')
  assert.equal(sample(100, 13), 'checking')
  assert.equal(sample(133, 13), 'ready')
  assert.equal(gate.finish(), 'captured')
})

test('fast swipes preserve the sharpest verified image and finish the last appraisal once', () => {
  const jobs: string[] = []
  const gate = new CaptureGate<string>((job) => {
    jobs.push(job)
    return true
  })
  const a = { ...frame, fills: [13, 15, 15] }
  const b = { ...a, cp: mask(28) }
  const c = { ...a, name: mask(39) }
  gate.observe(a, 0, () => 'first')
  gate.observe({ ...a, contrast: 120 }, 33, () => 'sharp')
  gate.observe({ ...a, contrast: 50 }, 66, () => 'blurry')
  assert.deepEqual(jobs, [])
  gate.observe(b, 99, () => 'swiping')
  assert.deepEqual(jobs, ['sharp'])
  gate.observe(b, 132, () => 'second')
  gate.observe(c, 165, () => 'another swipe')
  assert.deepEqual(jobs, ['sharp', 'second'])
  gate.observe(c, 198, () => 'faint')
  gate.observe({ ...c, contrast: 145 }, 231, () => 'clear')
  assert.equal(gate.finish(), 'captured')
  gate.finish()
  assert.deepEqual(jobs, ['sharp', 'second', 'clear'])
})

test('brief partial fills, mixed transitions and single frames are discarded', () => {
  const jobs: string[] = []
  const gate = new CaptureGate<string>((job) => {
    jobs.push(job)
    return true
  })
  const stable = { ...frame, fills: [13, 15, 15] }
  const rising: FrameSignature = { ...frame, ivs: [8, 9, 10], fills: [8, 9, 10] }
  for (const t of [0, 33, 66]) gate.observe(rising, t, () => 'partial')
  for (const t of [99, 132]) gate.observe(stable, t, () => 'settled')
  gate.observe({ ...stable, name: mask(39) }, 165, () => 'mixed')
  for (const t of [198, 231]) gate.observe({ ...stable, cp: undefined }, t, () => 'missing CP')
  gate.finish()
  for (const t of [264, 297]) gate.observe({ ...stable, fills: [13.4, 15, 15] }, t, () => 'between ticks')
  gate.finish()
  assert.deepEqual(jobs, ['settled'])
})

test('timer fallback skips repeated video frames and cancels on stop', (t) => {
  let tick!: () => void
  let cleared = false
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setInterval(fn: () => void, ms: number) {
        tick = fn
        assert.equal(ms, 1000 / 30)
        return 42
      },
      clearInterval(id: number) {
        cleared = id === 42
      },
    },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'window'))
  let totalVideoFrames = 1
  const video = { currentTime: 0, getVideoPlaybackQuality: () => ({ totalVideoFrames }) }
  const samples: number[] = []
  const stop = watchVideoFrames(video as HTMLVideoElement, (time) => samples.push(time))
  tick()
  video.currentTime = 0.033
  tick()
  totalVideoFrames++
  video.currentTime = 0.067
  tick()
  assert.deepEqual(samples, [0, 67])
  stop()
  assert.ok(cleared)
})

test('a changed name, digit, IV, gap or disappearing bars restarts confirmation', () => {
  const guard = new CaptureGate<boolean>(() => true)
  const accept = () => true
  const frames: FrameSignature[] = [
    frame,
    { ...frame, cp: mask(27) },
    { ...frame, name: mask(38) },
    { ...frame, ivs: [12, 15, 15] },
  ]
  let t = 0
  for (const next of frames) {
    assert.equal(guard.observe(next, (t += 80), accept), 'checking')
    assert.equal(guard.observe(next, (t += 80), accept), 'checking')
    assert.equal(guard.observe(next, (t += 80), accept), 'captured')
  }
  assert.equal(guard.observe(frame, (t += 80), accept), 'checking')
  assert.equal(guard.observe(frame, (t += 80), accept), 'checking')
  guard.finish()
  assert.equal(guard.observe(frame, (t += 80), accept), 'checking')
  assert.equal(guard.observe(frame, (t += 80), accept), 'checking')
  assert.equal(guard.observe(frame, (t += 850), accept), 'checking')
})

test('the same IV spread can belong to two different CPs, and a full queue retries', () => {
  const next = { ...frame, cp: mask(28) }
  const jobs: FrameSignature[] = []
  let full = false
  const guard = new CaptureGate<FrameSignature>((f) => {
    if (full) return false
    jobs.push(f)
    return true
  })
  for (const t of [0, 80, 160]) guard.observe(frame, t, () => frame)
  for (const t of [240, 320]) guard.observe(next, t, () => next)
  full = true
  assert.equal(guard.observe(next, 400, () => next), 'full')
  full = false
  assert.equal(guard.observe(next, 480, () => next), 'captured')
  assert.deepEqual(jobs, [frame, next])
})

test('slow recognition preserves order, review frames, capacity and recovery after failure', async () => {
  const results: string[] = []
  const counts: number[] = []
  let release!: () => void
  const slow = new Promise<void>((resolve) => {
    release = resolve
  })
  let drained!: () => void
  const done = new Promise<void>((resolve) => {
    drained = resolve
  })
  const queue = new CaptureQueue(
    async (image, ivs) => {
      await slow
      if (image.width === 2) throw new Error('OCR timeout')
      return { ...marowak, cp: image.width, ivs }
    },
    (count) => {
      counts.push(count)
      if (!count) drained()
    },
  )
  const enqueue = (i: number) =>
    queue.enqueue(
      { frame: { width: i } as ImageData, ivs: [i, 15, 15], preview: 'image' + i },
      (reading, preview) =>
        results.push([reading.review ? 'review' : reading.cp, reading.ivs[0], preview].join('/')),
    )
  for (let i = 1; i <= maxPending; i++) assert.ok(enqueue(i))
  assert.equal(enqueue(maxPending + 1), false)
  assert.equal(results.length, 0)
  assert.equal(counts.at(-1), maxPending)
  release()
  await done
  assert.equal(results.length, maxPending)
  assert.deepEqual(results.slice(0, 3), ['1/1/image1', 'review/2/image2', '3/3/image3'])
  assert.equal(counts.at(-1), 0)
})

test('only unambiguous forms with a possible current CP can auto-save', () => {
  assert.equal(reviewReason(marowak), undefined)
  assert.equal(reviewReason({ ...marowak, cp: undefined }), 'Check the CP')
  assert.equal(reviewReason({ ...marowak, id: '' }), 'Confirm the Pokémon')
  assert.equal(reviewReason({ ...marowak, review: true }), 'Confirm the form')
  assert.equal(
    reviewReason({ id: 'mudkip', ivs: [0, 15, 15], cp: 999, review: false }),
    'CP and IVs don’t match',
  )
  assert.equal(ivPercent(marowakEntry.ivs), '95.6%')
  assert.equal(ivPercent([0, 0, 0]), '0%')
  assert.equal(ivPercent([15, 15, 15]), '100%')
})

test('history counts each distinct repeat once and replaces a resolved preview', () => {
  const item: ScanRecord = { entry: marowakEntry, key: entryKey(marowakEntry), status: 'saved' }
  const repeat: ScanRecord = { ...item, status: 'duplicate' }
  const review = upsertRecord([], { ...item, status: 'review', preview: 'temporary' })
  const saved = upsertRecord(review, item)
  assert.deepEqual(saved, [item])
  const repeated = upsertRecord(saved, repeat)
  assert.deepEqual(repeated, [{ ...item, repeated: true }])
  assert.equal(upsertRecord(repeated, repeat), repeated)
  const entry = { ...marowakEntry, cp: 825 }
  assert.equal(upsertRecord(repeated, { ...item, entry, key: entryKey(entry) }).length, 2)
  assert.deepEqual(upsertRecord([repeat], repeat), [repeat])
})

test('crop detects a portrait display inside a window with side borders and a title bar', () => {
  const width = 640,
    height = 400,
    data = new Uint8ClampedArray(4 * width * height)
  for (let y = 20; y < 390; y++) {
    for (let x = 220; x < 400; x++) {
      data.set(y < 170 ? [60, 50, 97, 255] : [255, 230, 185, 255], 4 * (y * width + x))
    }
  }
  const crop = detectPhone({ width, height, data })
  assert.deepEqual(crop, { x: 220 / width, y: 20 / height, width: 180 / width, height: 370 / height })
  assert.ok(isPortrait(crop, width / height))
  assert.ok(!isPortrait(crop, 4))
  assert.ok(!isPortrait({ ...crop, width: 0 }, 1))
  data.fill(0)
  assert.deepEqual(detectPhone({ width, height, data }), fullFrame)
  assert.ok(!isPortrait(fullFrame, width / height))
  assert.ok(isPortrait(fullFrame, 360 / 780))
})

test('AirDroid side controls and header stay outside the phone crop', () => {
  const width = 928,
    height = 960
  const data = new Uint8ClampedArray(width * height * 4)
  const rect = (x: number, y: number, w: number, h: number, color: number[]) => {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) data.set(color, 4 * (row * width + col))
    }
  }
  rect(242, 0, 445, 320, [5, 58, 99, 255])
  rect(242, 320, 445, 640, [255, 243, 158, 255])
  rect(40, 25, 150, 16, [255, 255, 255, 255])
  rect(900, 360, 28, 248, [48, 59, 91, 255])
  rect(909, 406, 15, 12, [255, 255, 255, 255])
  const crop = detectPhone({ width, height, data })
  assert.deepEqual(crop, { x: 242 / width, y: 0, width: 445 / width, height: 1 })
})

test('ending window sharing stops all tracks and cancellation explains how to reconnect', () => {
  const stopped: number[] = []
  const stream = {
    getTracks: () => [1, 2].map((id) => ({ stop: () => stopped.push(id) })),
  } as unknown as MediaStream
  stopCapture(stream)
  assert.deepEqual(stopped, [1, 2])
  assert.match(captureError({ name: 'NotAllowedError' }), /Nothing was shared/)
})
