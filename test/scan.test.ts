import test from 'node:test'
import assert from 'node:assert/strict'
import { readBars, scan } from '../src/scan'
import type { IVs } from '../src/rank'

function appraisal(ivs: IVs, width = 600, height = 1200) {
  const data = new Uint8Array(width * height * 4).fill(255)
  const length = Math.round(width * 0.347)
  const left = Math.round(width * 0.117)
  ivs.forEach((value, i) => {
    const start = Math.round(height * 0.7 + width * 0.091 * i)
    for (let y = start; y < start + Math.round(width * 0.021); y++) {
      for (let x = 0; x < length; x++) {
        if (Math.abs(x - length / 3) < 0.003 * width || Math.abs(x - (2 * length) / 3) < 0.003 * width)
          continue
        const color =
          x >= (value * length) / 15 ? [226, 226, 228] : value === 15 ? [225, 125, 135] : [246, 164, 75]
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
    assert.deepEqual(readBars(appraisal(ivs, 900, 1950)), ivs)
  }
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
