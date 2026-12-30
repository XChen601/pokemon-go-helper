import assert from 'node:assert/strict'
import test from 'node:test'
import { entryKey, ivPercent, type Entry } from '../src/rank'
import {
  detectPhone,
  fullFrame,
  isPortrait,
  reviewReason,
  CaptureGate,
  nearTicks,
  RecordingPanels,
  ScanSession,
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

test('divider gaps allow a short reading only just below 5 and 10', () => {
  // The same 14/5/6 screen measured 4.81 at 450px and 4.775 at 900px.
  for (const defense of [4.81, 4.775]) {
    assert.ok(nearTicks({ ivs: [14, 5, 6], fills: [13.99, defense, 5.93] }))
  }
  assert.ok(nearTicks({ ivs: [10, 4, 11], fills: [9.75, 3.94, 10.96] }))
  for (const fill of [4.68, 5.25, 6.75, 9.68, 10.25]) {
    assert.ok(!nearTicks({ ivs: [Math.round(fill), 15, 0], fills: [fill, 15, 0] }))
  }
})

test('a recording tracks sliding labels while independently checking that the IV bars settle', () => {
  const panels = new RecordingPanels()
  const jobs: number[] = []
  const gate = new CaptureGate<number>((t) => !!jobs.push(t))
  function sample(t: number, offset: number | undefined, defense: number, width: number) {
    const next = panels.observe({
      offset, name: mask(width), cp: mask(width + 5), contrast: 140,
      ivs: [14, Math.round(defense), 6], fills: [13.94, defense, 5.96],
    }, t)
    if (next) gate.observe(next, t, () => t)
  }
  sample(0, 0.08, 7, 10)
  sample(33, 0.026, 6, 15)
  sample(66, 0.02, 6, 20)
  sample(99, 0.013, 4.81, 25)
  sample(132, 0.007, 4.81, 30)
  sample(165, 0.001, 4.81, 35)
  sample(198, -0.09, 4.81, 40)
  sample(231, undefined, 4.81, 45)
  // Another Pokémon has identical IVs but a different name and CP.
  sample(264, 0.021, 4.81, 50)
  sample(297, 0.01, 4.81, 55)
  sample(330, 0, 4.81, 60)
  gate.finish()
  assert.deepEqual(jobs, [165, 330])
})

test('centered recordings distinguish a cut to new digits even without a visible swipe', () => {
  const panels = new RecordingPanels()
  const jobs: number[] = []
  const gate = new CaptureGate<number>((n) => !!jobs.push(n))
  let t = 0
  for (const cp of [mask(11), mask(38)]) {
    for (let i = 0; i < 8; i++) {
      const next = panels.observe({ ...frame, cp, offset: 0, fills: [13, 15, 15] }, t)!
      gate.observe(next, t, () => t)
      t += 33
    }
  }
  gate.finish()
  assert.deepEqual(jobs, [33, 297])
  assert.equal(panels.observe(frame, t + 300), frame)
})

test('three stable samples buffer once even with small text noise and a long hold', () => {
  let count = 0
  const guard = new CaptureGate<boolean>(() => {
    count++
    return true
  })
  for (const time of [0, 33]) assert.equal(guard.observe(frame, time, () => true), 'checking')
  assert.equal(guard.observe({ ...frame, cp: mask(21) }, 67, () => true), 'ready')
  for (const time of [100, 133]) assert.equal(guard.observe(frame, time, () => true), 'ready')
  for (let time = 166; time < 2000; time += 33) {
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

test('changed labels or IVs need confirmation, while gaps preserve already captured screens', () => {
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
  assert.equal(guard.observe(frame, (t += 80), accept), 'captured')
  guard.finish()
  assert.equal(guard.observe(frame, (t += 850), accept), 'captured')
  const fresh = { ...frame, cp: mask(35) }
  for (const gap of [80, 80, 850]) assert.equal(guard.observe(fresh, (t += gap), accept), 'checking')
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

test('pause, video gaps, missing text and small label translations keep the capture lock', () => {
  const session = new ScanSession()
  const jobs: number[] = []
  const makeGate = () => new CaptureGate<number>((job) => !!jobs.push(job), session)
  const first = makeGate()
  const label = (dx: number, dy: number) => {
    const data = new Uint8ClampedArray(40 * 20).fill(255)
    for (let y = 4; y < 15; y++) {
      for (const x of [6, 10, 19, 24]) data[(y + dy) * 40 + x + dx] = 0
    }
    return { data, width: 40, height: 20 }
  }
  const a = { ...frame, name: label(0, 0), fills: [13, 15, 15] }
  for (const time of [0, 33, 66]) first.observe(a, time, () => time)
  first.finish()
  const resumed = makeGate()
  const unexpected = () => assert.fail('already captured, no full-resolution read needed')
  let time = 700
  for (const next of [
    { ...a, name: label(-1, 1) },
    { ...a, name: label(2, -1) },
    { ...a, cp: undefined },
    { ...a, name: undefined },
    { ...a, cp: undefined, name: undefined },
    a,
  ]) {
    for (let i = 0; i < 5; i++) assert.equal(resumed.observe(next, (time += 33), unexpected), 'captured')
  }
  resumed.finish()
  assert.deepEqual(jobs, [33])
})

test('a small localized digit change still counts as a new CP on a fast swipe', () => {
  const data = new Uint8ClampedArray(80 * 40).fill(255)
  for (let y = 5; y < 25; y++) {
    for (const x of [5, 21, 37, 53]) data.fill(0, y * 80 + x, y * 80 + x + 5)
  }
  const changed = data.slice()
  // Change 20 out of 400 pixels in just the last digit.
  for (let y = 10; y < 14; y++) changed.fill(255, y * 80 + 53, y * 80 + 58)
  const jobs: number[] = []
  const gate = new CaptureGate<number>((job) => !!jobs.push(job))
  for (const [i, pixels] of [data, changed].entries()) {
    const next = { ...frame, fills: [13, 15, 15], cp: { data: pixels, width: 80, height: 40 } }
    for (const t of [0, 33]) gate.observe(next, i * 66 + t, () => i)
  }
  gate.finish()
  assert.deepEqual(jobs, [0, 1])
})

test('a stalled bar or stale IVs under a new label produce only the final valid reading', () => {
  const settled: FrameSignature = { ...frame, ivs: [11, 15, 11], fills: [11, 15, 11] }
  for (const value of [10.4, 10, 12]) {
    const jobs: number[] = []
    const gate = new CaptureGate<number>((job) => !!jobs.push(job))
    const partial: FrameSignature = { ...settled, ivs: [Math.round(value), 15, 11], fills: [value, 15, 11] }
    for (const t of [0, 33, 67, 100]) {
      gate.observe(partial, t, () => {
        assert.notEqual(value, 10.4, 'off-tick measurements must never trigger a snapshot')
        return value
      })
    }
    for (const t of [133, 167, 200, 233, 267, 300]) gate.observe(settled, t, () => 11)
    // The next Pokémon's IVs can precede its name and CP by a few frames.
    for (const t of [333, 367, 400]) gate.observe(partial, t, () => value)
    const next = { ...settled, cp: mask(34) }
    for (const t of [433, 467]) gate.observe(next, t, () => 99)
    gate.finish()
    assert.deepEqual(jobs, [11, 99])
  }
})

test('a sustained IV change under the same name and CP is still eligible', () => {
  const jobs: number[] = []
  const gate = new CaptureGate<number>((job) => !!jobs.push(job))
  let time = 0
  for (const attack of [10, 11]) {
    const sameLabel: FrameSignature = { ...frame, ivs: [attack, 15, 11], fills: [attack, 15, 11] }
    for (let i = 0; i < 6; i++) gate.observe(sameLabel, (time += 33), () => attack)
  }
  assert.deepEqual(jobs, [10, 11])
})

test('losing CP during a bar change waits for the label before choosing which readings to keep', () => {
  for (const changed of [true, false]) {
    const jobs: number[] = []
    const gate = new CaptureGate<number>((job) => !!jobs.push(job))
    const a = { ...frame, fills: [13, 15, 15] }
    const b: FrameSignature = { ...a, ivs: [14, 15, 15], fills: [14, 15, 15], cp: changed ? mask(35) : a.cp }
    for (const t of [0, 33, 66]) gate.observe(a, t, () => 13)
    gate.observe({ ...b, cp: undefined }, 99, () => assert.fail())
    for (const t of [132, 165]) gate.observe(b, t, () => 14)
    gate.finish()
    assert.deepEqual(jobs, changed ? [13, 14] : [14])
  }
})

test('fast backtracking skips pending and recently completed scans before the queue increments', async () => {
  const counts: number[] = [], results: number[] = []
  let drained!: () => void
  const done = new Promise<void>((resolve) => { drained = resolve })
  const queue = new CaptureQueue(
    async (image) => ({ ...marowak, cp: image.width }),
    (count) => {
      counts.push(count)
      if (count === 0) drained()
    },
  )
  let snapshots = 0, time = 0
  const gate = new CaptureGate<number>((cp) => queue.enqueue(
    { frame: { width: cp } as ImageData, ivs: marowak.ivs },
    (read) => results.push(read.cp!),
  ))
  const swipe = (i: number) => {
    const next = { ...frame, cp: mask(11 + i * 8), fills: [13, 15, 15] }
    for (let n = 0; n < 2; n++) {
      gate.observe(next, (time += 33), () => {
        snapshots++
        return i + 100
      })
    }
  }
  for (let i = 0; i < maxPending; i++) swipe(i)
  gate.finish()
  assert.ok(queue.full)
  for (let i = maxPending - 1; i >= 0; i--) swipe(i)
  assert.equal(counts.length, maxPending)
  await done
  swipe(0)
  gate.finish()
  assert.equal(snapshots, maxPending)
  assert.deepEqual(results, Array.from({ length: maxPending }, (_, i) => i + 100))
  assert.equal(counts.at(-1), 0)
})

test('only new reviews encode previews, and a review cannot downgrade a verified scan', () => {
  const session = new ScanSession()
  let saves = 0, previews = 0
  const submit = (read: Reading) => session.result(read, () => {
    saves++
    return 'saved'
  }, () => 'image' + ++previews)
  const item = submit(marowak)!
  assert.equal(item.status, 'saved')
  assert.equal(previews, 0)
  assert.equal(submit({ ...marowak, review: true }), undefined)
  const uncertain = { ...marowak, id: '', review: true }
  assert.equal(submit(uncertain)?.preview, 'image1')
  assert.equal(submit(uncertain), undefined)
  assert.equal(submit(marowak), undefined)
  assert.equal(previews, 1)
  assert.equal(saves, 1)
  assert.deepEqual(upsertRecord([item], { ...item, status: 'review' }), [item])
  const existing = new ScanSession().result(marowak, () => 'duplicate', () => assert.fail())
  assert.equal(existing?.status, 'duplicate')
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
      { frame: { width: i } as ImageData, ivs: [i, 15, 15] },
      (reading) => results.push([reading.review ? 'review' : reading.cp, reading.ivs[0]].join('/')),
    )
  for (let i = 1; i <= maxPending; i++) assert.ok(enqueue(i))
  assert.equal(enqueue(maxPending + 1), false)
  assert.equal(results.length, 0)
  assert.equal(counts.at(-1), maxPending)
  release()
  await done
  assert.equal(results.length, maxPending)
  assert.deepEqual(results.slice(0, 3), ['1/1', 'review/2', '3/3'])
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
