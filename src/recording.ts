export function isRecording(file: File) {
  return file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|mkv|ogv|avi)$/i.test(file.name)
}

export function videoTime(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export type Playback = { elapsed: number; duration?: number }

const unreadable = 'Couldn’t play this recording. Try an MP4 (H.264) or WebM video that plays in this browser.'

// Own the file for one scan. Pausing, changing the crop or waiting for OCR
// must not reload the source or advance playback while frames are ignored.
export function openRecording(
  video: HTMLVideoElement,
  file: File,
  progress: (time: Playback) => void,
  onFinish: (error?: string) => void,
) {
  const url = URL.createObjectURL(file)
  let paused = true
  let stopped = false
  let attempt = 0

  function update() {
    const { currentTime, duration } = video
    // Some screen recorders don't put a duration in the WebM header.
    progress({ elapsed: currentTime, duration: Number.isFinite(duration) && duration > 0 ? duration : undefined })
  }

  // A decoding error can both dispatch an error event and reject play().
  function finish(message?: string) {
    if (stopped) return
    stopped = true
    onFinish(message)
  }

  function failed() {
    finish(unreadable)
  }

  function loaded() {
    if (!video.videoWidth || !video.videoHeight) failed()
    else update()
  }

  function ended() {
    finish()
  }

  function syncPlayback() {
    if (stopped) return
    const token = ++attempt
    if (paused || document.hidden) {
      video.pause()
    } else {
      void video.play().catch(() => {
        // A pause or unmount can interrupt a pending play() promise.
        if (attempt === token) failed()
      })
    }
  }

  video.addEventListener('loadedmetadata', loaded)
  video.addEventListener('timeupdate', update)
  video.addEventListener('ended', ended)
  video.addEventListener('error', failed)
  document.addEventListener('visibilitychange', syncPlayback)
  video.src = url

  return {
    setPaused(value: boolean) {
      paused = value
      syncPlayback()
    },
    dispose() {
      stopped = true
      video.removeEventListener('loadedmetadata', loaded)
      video.removeEventListener('timeupdate', update)
      video.removeEventListener('ended', ended)
      video.removeEventListener('error', failed)
      document.removeEventListener('visibilitychange', syncPlayback)
      video.pause()
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
    },
  }
}
