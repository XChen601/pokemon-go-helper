import { scan, scanWidth, type Pixels, type Recognize } from './scan'
import type { IVs } from './rank'
import type { Worker } from 'tesseract.js'
import { detectPhone, isPortrait } from './live'

let worker: Promise<Worker> | undefined
async function getWorker() {
  const { createWorker } = await import('tesseract.js')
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
  return worker
}

export function warmOCR() {
  // Retry on demand if the local assets weren't ready at connection time.
  void getWorker().catch(() => {})
}

const recognize: Recognize = async ({ width, height, data }, digits) => {
  const { PSM } = await import('tesseract.js')
  const engine = await getWorker()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width, height)
  const rgba = new Uint32Array(image.data.buffer)
  for (let k = 0; k < data.length; k++) rgba[k] = data[k] ? 0xffffffff : 0xff000000
  context.putImageData(image, 0, 0)
  await engine.setParameters({
    tessedit_pageseg_mode: height > 120 ? PSM.SINGLE_BLOCK : PSM.SINGLE_LINE,
    tessedit_char_whitelist: digits ? '0123456789' : '',
  })
  return (await engine.recognize(canvas)).data.text
}

// Use the same bounded probe for an uploaded cast screenshot, the live video
// and the crop editor. Draw the final crop from the original at scan resolution.
export function phoneSnapshot(source: HTMLVideoElement | HTMLImageElement, canvas: HTMLCanvasElement) {
  const w = 'videoWidth' in source ? source.videoWidth : source.naturalWidth
  const h = 'videoHeight' in source ? source.videoHeight : source.naturalHeight
  const scale = Math.min(1, 960 / h, 1440 / w)
  const width = Math.max(1, Math.round(w * scale))
  const height = Math.max(1, Math.round(h * scale))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, width, height)
  return detectPhone(ctx.getImageData(0, 0, width, height))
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
  const area = phoneSnapshot(img, canvas)
  const { naturalWidth: width, naturalHeight: height } = img
  if (!isPortrait(area, width / height))
    throw new Error('Use a portrait screenshot with the full appraisal screen visible.')
  const w = (canvas.width = scanWidth)
  const h = (canvas.height = Math.round((w * area.height * height) / (area.width * width)))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, area.x * width, area.y * height, area.width * width, area.height * height, 0, 0, w, h)
  return analyzePixels(ctx.getImageData(0, 0, w, h))
}

// Name and CP use different OCR settings. Finish an in-flight scan before
// sharing the worker with another source after a pause or a page change.
let ready = Promise.resolve()
export function analyzePixels(img: Pixels, ivs?: IVs) {
  const result = ready.then(() => recognizeFrame(img, ivs))
  ready = result.then(
    () => {},
    () => {},
  )
  return result
}

async function recognizeFrame(img: Pixels, ivs?: IVs) {
  // A failed worker startup must not leave the scanner overlay blocking manual entry.
  let timeout: number | undefined
  try {
    return await Promise.race([
      scan(img, recognize, ivs),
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
