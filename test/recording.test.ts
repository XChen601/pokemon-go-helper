import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import test, { type TestContext } from 'node:test'
import { isRecording, openRecording, videoTime, type Playback } from '../src/recording'

test('video drops use MIME type or a recording extension without changing screenshot handling', () => {
  assert.ok(isRecording(new File([], 'screen', { type: 'video/webm' })))
  assert.ok(isRecording(new File([], 'Appraisals.MOV')))
  assert.ok(isRecording(new File([], 'scan.mp4', { type: 'application/octet-stream' })))
  assert.ok(!isRecording(new File([], 'screen.mp4.jpg', { type: 'image/jpeg' })))
  assert.equal(videoTime(125.9), '2:05')
})

function setup(t: TestContext) {
  const page = Object.assign(new EventTarget(), { hidden: false })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: page })
  t.after(() => Reflect.deleteProperty(globalThis, 'document'))
  const video = Object.assign(new EventTarget(), {
    videoWidth: 900, videoHeight: 1950, duration: Infinity, currentTime: 0, paused: true, src: '',
    async play() { this.paused = false },
    pause() { this.paused = true },
    removeAttribute(name: string) {
      assert.equal(name, 'src')
      this.src = ''
    },
    load() { this.currentTime = 0 },
  })
  const progress: Playback[] = []
  const results: (string | undefined)[] = []
  const player = openRecording(
    video as unknown as HTMLVideoElement,
    new File(['frames'], 'test.webm'),
    (time) => progress.push(time),
    (error) => results.push(error),
  )
  return { page, video, player, progress, results }
}

test('a recording pauses while hidden or blocked without reloading, then releases its URL', (t) => {
  const { page, video, player, progress, results } = setup(t)
  const url = video.src
  assert.ok(resolveObjectURL(url))
  player.setPaused(false)
  video.dispatchEvent(new Event('loadedmetadata'))
  assert.deepEqual(progress.at(-1), { elapsed: 0, duration: undefined })
  video.duration = 60
  video.currentTime = 11
  video.dispatchEvent(new Event('timeupdate'))
  assert.deepEqual(progress.at(-1), { elapsed: 11, duration: 60 })
  const hide = (hidden: boolean) => {
    page.hidden = hidden
    page.dispatchEvent(new Event('visibilitychange'))
  }
  hide(true)
  assert.ok(video.paused)
  hide(false)
  assert.ok(!video.paused)
  player.setPaused(true)
  hide(true)
  hide(false)
  assert.ok(video.paused)
  player.setPaused(false)
  assert.ok(!video.paused)
  assert.equal(video.currentTime, 11)
  assert.equal(video.src, url)
  video.dispatchEvent(new Event('ended'))
  assert.deepEqual(results, [undefined])
  player.dispose()
  assert.equal(resolveObjectURL(url), undefined)
  assert.equal(video.src, '')
  hide(false)
  assert.ok(video.paused)
  video.dispatchEvent(new Event('error'))
  video.dispatchEvent(new Event('timeupdate'))
  assert.equal(progress.length, 2)
  assert.equal(results.length, 1)
})

test('a pause or stop can interrupt a pending play request without reporting an error', async (t) => {
  const { video, player, results } = setup(t)
  video.play = async () => { throw new Error('Interrupted') }
  player.setPaused(false)
  player.setPaused(true)
  await Promise.resolve()
  player.setPaused(false)
  player.dispose()
  await Promise.resolve()
  assert.deepEqual(results, [])
})

test('unplayable or audio-only files report one actionable failure', async (t) => {
  const { video, player, results } = setup(t)
  video.play = async () => { throw new Error('Unsupported') }
  player.setPaused(false)
  video.videoWidth = 0
  video.dispatchEvent(new Event('loadedmetadata'))
  video.dispatchEvent(new Event('error'))
  await Promise.resolve()
  assert.equal(results.length, 1)
  assert.match(results[0]!, /MP4.*WebM/)
  player.dispose()
})
