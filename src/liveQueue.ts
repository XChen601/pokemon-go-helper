import type { Capture } from './liveCapture'
import type { Reading } from './live'
import type { IVs } from './rank'

// A typical 900 × 1950 frame is about 7 MB. Bound the backlog, including
// the active job, and never evict a frame already acknowledged to the user.
export const maxPending = 8
type Recognize = (frame: ImageData, ivs: IVs) => Promise<Reading>

export class CaptureQueue {
  private size = 0
  private tail = Promise.resolve()
  private readonly read: Recognize
  private readonly progress: (count: number) => void

  constructor(read: Recognize, progress: (count: number) => void) {
    this.read = read
    this.progress = progress
  }

  get full() {
    return this.size >= maxPending
  }

  enqueue(capture: Capture, complete: (read: Reading, preview: string) => void) {
    if (this.full) return false
    this.progress(++this.size)
    const run = async () => {
      const { frame, ivs, preview } = capture
      let read: Reading
      try {
        read = await this.read(frame, ivs)
      } catch {
        read = { id: '', ivs, review: true }
      }
      try {
        complete(read, preview)
      } finally {
        this.progress(--this.size)
      }
    }
    this.tail = this.tail.then(run, run)
    return true
  }
}
