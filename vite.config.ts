import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFileSync, mkdirSync } from 'node:fs'

// Keep the OCR worker, WASM, and language model on the app's own origin.
const ocr = 'public/ocr'
mkdirSync(ocr, { recursive: true })
for (const path of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
]) {
  copyFileSync('node_modules/' + path, ocr + '/' + path.split('/').pop())
}
export default defineConfig({ plugins: [react()] })
