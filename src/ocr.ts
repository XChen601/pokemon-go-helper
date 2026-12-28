import { scan, scanWidth, type Recognize } from './scan'
import type { Worker } from 'tesseract.js'

let worker: Promise<Worker> | undefined
const recognize: Recognize = async ({ width, height, data }, digits) => {
  const { createWorker, PSM } = await import('tesseract.js')
  const dir = new URL('/ocr', location.href).href
  worker ??= createWorker('eng', 1, {
    langPath: dir,
    workerPath: dir + '/worker.min.js',
    corePath: dir,
    workerBlobURL: false,
    cacheMethod: 'none',
  }).catch((e) => {
    worker = undefined
    throw e
  })
  const engine = await worker
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  for (let k = 0; k < data.length; k++) {
    image.data.fill(data[k], 4 * k, 4 * k + 3)
    image.data[4 * k + 3] = 255
  }
  context.putImageData(image, 0, 0)
  await engine.setParameters({
    tessedit_pageseg_mode: height > 120 ? PSM.SINGLE_BLOCK : PSM.SINGLE_LINE,
    tessedit_char_whitelist: digits ? '0123456789' : '',
  })
  return (await engine.recognize(canvas)).data.text
}

export async function analyzeFile(file: File) {
  const img = new Image()
  const url = URL.createObjectURL(file)
  img.src = url
  try {
    await img.decode()
  } catch {
    throw new Error('This image couldn’t be opened. Choose a PNG, JPEG or WebP screenshot.')
  } finally {
    URL.revokeObjectURL(url)
  }
  const canvas = document.createElement('canvas')
  const w = (canvas.width = scanWidth)
  const h = (canvas.height = Math.round((w * img.naturalHeight) / img.naturalWidth))
  if (h < w * 1.15 || h > w * 3)
    throw new Error('Use a portrait screenshot with the full appraisal screen visible.')
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, w, h)
  // A failed worker startup must not leave the scanner overlay blocking manual entry.
  let timeout: number | undefined
  try {
    return await Promise.race([
      scan(ctx.getImageData(0, 0, w, h), recognize),
      new Promise<never>((_, reject) => {
        timeout = window.setTimeout(() => {
          void worker?.then((engine) => engine.terminate()).catch(() => {})
          worker = undefined
          reject(new Error('The scanner timed out. Try again or enter the appraisal manually.'))
        }, 30000)
      }),
    ])
  } finally {
    window.clearTimeout(timeout)
  }
}
