import { createWorker, PSM } from 'tesseract.js'
import sharp from 'sharp'
import { scan, scanWidth, type Recognize } from '../src/scan'
import { rankIVs, leagues } from '../src/rank'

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
    const { data, info } = await sharp(path)
      .rotate()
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
