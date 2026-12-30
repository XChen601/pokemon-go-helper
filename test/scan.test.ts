import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { measureBars, readBars, scan, textMasks } from '../src/scan'
import { fullFrame, nearTicks } from '../src/live'
import { reviewImage, watchAppraisals, type Capture, type ScanState } from '../src/liveCapture'
import type { IVs } from '../src/rank'

function appraisal(ivs: IVs, width = 600, height = 1200, empty = [226, 226, 228]) {
  const data = new Uint8Array(width * height * 4).fill(255)
  const length = Math.round(width * 0.347)
  const left = Math.round(width * 0.117)
  ivs.forEach((value, i) => {
    const start = Math.round(height * 0.7 + width * 0.091 * i)
    for (let y = start; y < start + Math.round(width * 0.021); y++) {
      for (let x = 0; x < length; x++) {
        if (Math.abs(x - length / 3) < 0.003 * width || Math.abs(x - (2 * length) / 3) < 0.003 * width)
          continue
        const color = x >= (value * length) / 15 ? empty : value === 15 ? [225, 125, 135] : [246, 164, 75]
        data.set(color, (y * width + x + left) * 4)
      }
    }
  })
  return { width, height, data }
}

test('segmented bars include zero, dividers and perfect red bars', () => {
  for (let i = 0; i <= 15; i++) {
    const ivs: IVs = [i, 15 - i, 15]
    assert.deepEqual(readBars(appraisal(ivs, 360, 640)), ivs)
    for (const width of [450, 900]) {
      const bars = measureBars(appraisal(ivs, width, width * 975 / 450))!
      assert.deepEqual(bars.ivs, ivs)
      assert.ok(nearTicks(bars))
    }
  }
})

test('sharper CP edges score higher even when both masks have the same shape', () => {
  const image = appraisal([4, 8, 10], 450, 975)
  const digits = (background: number) => {
    image.data.fill(background, 0, 450 * 110 * 4)
    for (let y = 38; y < 62; y++) {
      image.data.fill(255, (450 * y + 210) * 4, (450 * y + 240) * 4)
    }
    return textMasks(image)
  }
  const clear = digits(40)
  const faint = digits(200)
  assert.ok(clear.cp)
  assert.deepEqual(clear.cp, faint.cp)
  assert.ok(clear.contrast > faint.contrast)
})

test('the HP line tracks a sliding card only when the whole line is visible', () => {
  function offset(shift: number, length: number) {
    const img = appraisal([14, 5, 6])
    for (let y = 491; y < 550; y++) {
      if (y >= 520 && y < 542) continue
      const bar = y >= 542
      const start = (bar ? 150 : 230) + shift
      for (let x = start; x < start + (bar ? length : 140); x++) {
        img.data.set(bar ? [95, 218, 168] : [60, 85, 88], 4 * (y * img.width + x))
      }
    }
    return textMasks(img).offset
  }
  assert.equal(offset(0, 300), 0)
  assert.ok(Math.abs(offset(12, 300)! - 0.02) < 0.001)
  assert.ok(Math.abs(offset(-36, 300)! + 0.06) < 0.001)
  assert.equal(offset(0, 250), undefined)
})

test('the CP crop keeps the crossbar of a leading 4 without including the smaller prefix', () => {
  const img = appraisal([9, 12, 15])
  img.data.fill(0, 0, 600 * 150 * 4)
  function stroke(x: number, y: number, width: number, height: number) {
    for (let j = y; j < y + height; j++) {
      img.data.fill(255, (600 * j + x) * 4, (600 * j + x + width) * 4)
    }
  }
  stroke(240, 80, 14, 18)
  stroke(278, 62, 5, 36)
  stroke(258, 86, 31, 4)
  const cp = textMasks(img).cp!
  const ink = cp.data.filter((pixel) => pixel === 0).length
  assert.equal(ink, 5 * 36 + (31 - 5) * 4)
})

test('live capture samples small frames and queues only confirmed full-size frames during rapid swipes', (t) => {
  replayAppraisals(t, new EventTarget())
})

test('recording frames without a media stream use the same IV checks and flush the last appraisal', (t) => {
  replayAppraisals(t, null)
})

function replayAppraisals(t: TestContext, track: EventTarget | null) {
  let callback!: VideoFrameRequestCallback
  let requested = 0, cancelled = 0
  const video = {
    videoWidth: 1080, videoHeight: 2340, readyState: 4,
    srcObject: track ? { getVideoTracks: () => [track] } : null,
    requestVideoFrameCallback(fn: VideoFrameRequestCallback) {
      callback = fn
      return ++requested
    },
    cancelVideoFrameCallback(id: number) {
      cancelled = id
    },
  } as unknown as HTMLVideoElement
  let ivs: IVs = [11, 15, 11]
  let mismatch: IVs | undefined = [1, 2, 3]
  const widths: number[] = []
  function canvas() {
    const surface = {
      width: 0, height: 0,
      getContext: () => ({
        canvas: surface,
        drawImage(source: unknown) {
          if (surface.width !== 225) assert.equal(source, video)
        },
        getImageData(_x: number, _y: number, w: number, h: number) {
          widths.push(w)
          return appraisal(w === 900 && mismatch ? mismatch : ivs, w, h)
        },
      }),
      toDataURL: () => assert.fail('video sampling must not encode review images'),
    }
    return surface as unknown as HTMLCanvasElement
  }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: canvas } })
  t.after(() => Reflect.deleteProperty(globalThis, 'document'))
  const jobs: Capture[] = []
  const states: ScanState[] = []
  const stop = watchAppraisals({
    video, preview: canvas(), crop: track ? fullFrame : null,
    state: (s) => states.push(s),
    enqueue: (job) => !!jobs.push(job),
    error: (message) => assert.fail(message),
  })
  let tick = 0
  function deliver(count: number) {
    for (let i = 0; i < count; i++) callback(0, { mediaTime: tick++ / 30 } as VideoFrameCallbackMetadata)
  }
  deliver(3)
  assert.deepEqual(widths, [450, 450, 450, 900])
  assert.deepEqual(states, ['checking', 'checking', 'checking'])
  assert.equal(jobs.length, 0)
  // Rounds to the same 11 as the detection frame, but still between ticks.
  mismatch = [11.4, 15, 11]
  deliver(3)
  assert.deepEqual(widths.slice(4), [450, 450, 450, 900])
  assert.deepEqual(states.slice(3), ['checking', 'checking', 'checking'])
  mismatch = undefined
  deliver(5)
  assert.equal(jobs.length, 0)
  deliver(1)
  assert.equal(jobs.length, 1)
  assert.equal(jobs[0].frame.width, 900)
  assert.equal(jobs[0].frame.height, 1950)
  ivs = [13, 11, 15]
  deliver(3)
  assert.equal(jobs.length, 1)
  assert.equal(states.at(-1), 'ready')
  if (track) track.dispatchEvent(new Event('mute'))
  else stop()
  assert.deepEqual(jobs.map((job) => job.ivs), [[11, 15, 11], [13, 11, 15]])
  assert.deepEqual(widths.slice(8), [450, 450, 450, 900, 450, 450, 450, 450, 450, 450, 900])
  if (!track) {
    assert.equal(cancelled, requested)
    return
  }
  assert.equal(states.at(-1), 'muted')
  ivs = [0, 15, 14]
  deliver(3)
  assert.equal(jobs.length, 2)
  stop()
  stop()
  assert.equal(jobs.length, 3)
  assert.deepEqual(jobs[2].ivs, [0, 15, 14])
  assert.equal(cancelled, requested)
}

test('review preview is built from the queued image even after the live canvas changes', (t) => {
  const captured = { width: 900, height: 1950 } as ImageData
  let source: ImageData | undefined
  function canvas() {
    const surface = {
      width: 0, height: 0,
      getContext: () => ({
        putImageData: (image: ImageData) => { source = image },
        drawImage: (from: HTMLCanvasElement) => {
          assert.equal(from.width, captured.width)
          assert.equal(from.height, captured.height)
        },
      }),
      toDataURL: (format: string) => format + '/' + surface.width,
    }
    return surface
  }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: canvas } })
  t.after(() => Reflect.deleteProperty(globalThis, 'document'))
  assert.equal(reviewImage(captured), 'image/jpeg/225')
  assert.equal(source, captured)
})

test('a softer CP mask with identical pixels skips the second OCR attempt', async () => {
  const image = appraisal([11, 15, 11])
  image.data.fill(0, 0, 600 * 150 * 4)
  for (let y = 65; y < 99; y++) image.data.fill(255, (y * 600 + 275) * 4, (y * 600 + 330) * 4)
  let attempts = 0
  const result = await scan(image, async (_, digits) => {
    if (!digits) return 'This Skarmory was caught'
    attempts++
    return '9999'
  })
  assert.equal(attempts, 1)
  assert.equal(result.review, true)
})

test('pale AirDroid tracks retain their full length, including zero and low IVs', () => {
  const spreads: IVs[] = [
    [11, 15, 11],
    [13, 11, 15],
    [0, 1, 2],
    [5, 10, 14],
  ]
  for (const ivs of spreads) {
    assert.deepEqual(readBars(appraisal(ivs, 420, 900, [247, 245, 246])), ivs)
  }
})

test('retry with a softer mask can restore missing CP strokes, but must match the IVs', async () => {
  const img = appraisal([11, 15, 11], 600, 1200, [247, 245, 246])
  // Model pale edges around white digits on a dark background. Supply OCR
  // results by the actual masks so this test stays independent of the model.
  img.data.fill(0, 0, 600 * 150 * 4)
  for (let y = 65; y < 99; y++) {
    for (let x = 275; x < 330; x++) {
      const shade = x < 285 ? 210 : 255
      img.data.set([shade, shade, shade, 255], (y * 600 + x) * 4)
    }
  }
  const check = (retry: string) =>
    scan(img, async ({ data }, digits) => {
      if (!digits) return 'This Skarmory was caught'
      const ink = data.reduce((count, shade) => count + Number(shade === 0), 0)
      return ink > 45 * 34 ? retry : '1167'
    })
  assert.deepEqual(await check('1162'), { id: 'skarmory', ivs: [11, 15, 11], cp: 1162, review: false })
  assert.deepEqual(await check('9999'), { id: 'skarmory', ivs: [11, 15, 11], cp: 1167, review: true })
})

test('unreadable name keeps the bars for manual review', async () => {
  const ivs: IVs = [13, 15, 15]
  const result = await scan(appraisal(ivs), async () => {
    throw Error('OCR unavailable')
  })
  assert.equal(result.review, true)
  assert.equal(result.id, '')
  assert.deepEqual(result.ivs, ivs)
})

test('rejects screenshots with no IV bars', async () => {
  const img = appraisal([0, 0, 0])
  img.data.fill(255)
  await assert.rejects(
    scan(img, async () => ''),
    /all three IV bars/,
  )
})
