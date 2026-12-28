import { createWorker, PSM } from 'tesseract.js'
import sharp from 'sharp'
import { scan, scanWidth, type Recognize } from '../src/scan'
import { rankIVs, leagues } from '../src/rank'
import { detectPhone } from '../src/live'

const worker = await createWorker('eng', 1, {
  langPath: 'node_modules/@tesseract.js-data/eng/4.0.0_best_int',
  cacheMethod: 'none',
})
const recognize: Recognize = async (mask, digits) => {
  const { data, width, height } = mask
  const png = await sharp(Buffer.from(data), { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer()
  await worker.setParameters({
    tessedit_pageseg_mode: height > 120 ? PSM.SINGLE_BLOCK : PSM.SINGLE_LINE,
    tessedit_char_whitelist: digits ? '0123456789' : '',
  })
  const { data: result } = await worker.recognize(png)
  return result.text
}

try {
  for (const path of process.argv.slice(2)) {
    const image = sharp(path).rotate()
    const sample = await image
      .clone()
      .resize({ width: 1440, height: 960, fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const area = detectPhone({ ...sample.info, data: sample.data })
    const { width, height } = (await image.metadata()).autoOrient
    const left = Math.round(area.x * width),
      top = Math.round(area.y * height)
    const { data, info } = await image
      .extract({
        left,
        top,
        width: Math.min(width - left, Math.round(area.width * width)),
        height: Math.min(height - top, Math.round(area.height * height)),
      })
      .resize(scanWidth)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const result = await scan({ data, width: info.width, height: info.height }, recognize)
    console.log(result)
    if (result.id) {
      for (const cap of leagues) console.log(rankIVs(result, cap, 50))
    }
  }
} finally {
  await worker.terminate()
}
