import assert from 'node:assert/strict'
import test from 'node:test'
import { entryKey, example, ivPercent } from '../src/rank'
import {
  detectPhone,
  fullFrame,
  isPortrait,
  reviewReason,
  StableReadings,
  upsertRecord,
  type Reading,
  type ScanRecord,
} from '../src/live'
import { captureError, stopCapture } from '../src/liveCapture'

const marowak: Reading = { ...example, review: false }

test('live readings require consecutive agreement over time and fire once while held', () => {
  const guard = new StableReadings()
  for (const t of [0, 120, 240, 400]) assert.equal(guard.observe(marowak, t), 'checking')
  assert.equal(guard.observe(marowak, 520), 'ready')
  assert.equal(guard.observe(marowak, 1000), 'held')
  assert.equal(guard.observe(marowak, 1500), 'held')
})

test('swipes, missing bars, a muted stream and changed confidence restart confirmation', () => {
  const guard = new StableReadings()
  const transitions: (Reading | null)[] = [
    marowak,
    { ...marowak, ivs: [12, 15, 15] },
    { ...marowak, cp: 775 },
    { ...marowak, id: 'marowak' },
    { ...marowak, review: true },
    null,
  ]
  let t = 0
  for (const next of transitions) {
    assert.equal(guard.observe(marowak, (t += 2000)), 'checking')
    assert.equal(guard.observe(marowak, (t += 300)), 'checking')
    assert.equal(
      guard.observe(next, (t += 300)),
      next === null ? 'waiting' : next === marowak ? 'ready' : 'checking',
    )
    if (next !== marowak) assert.equal(guard.observe(marowak, (t += 300)), 'checking')
  }
  assert.equal(guard.observe(marowak, (t += 300)), 'checking')
  assert.equal(guard.observe(marowak, (t += 300)), 'ready')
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
  assert.equal(ivPercent(example.ivs), '95.6%')
  assert.equal(ivPercent([0, 0, 0]), '0%')
  assert.equal(ivPercent([15, 15, 15]), '100%')
})

test('history counts each distinct repeat once and replaces a resolved preview', () => {
  const item: ScanRecord = { entry: example, key: entryKey(example), status: 'saved' }
  const repeat: ScanRecord = { ...item, status: 'duplicate' }
  const review = upsertRecord([], { ...item, status: 'review', preview: 'temporary' })
  const saved = upsertRecord(review, item)
  assert.deepEqual(saved, [item])
  const repeated = upsertRecord(saved, repeat)
  assert.deepEqual(repeated, [{ ...item, repeated: true }])
  assert.equal(upsertRecord(repeated, repeat), repeated)
  const entry = { ...example, cp: 825 }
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
