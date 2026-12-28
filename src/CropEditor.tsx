import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Check, Scan } from 'lucide-react'
import { fullFrame, isPortrait, type Crop } from './live'
import { phoneSnapshot } from './ocr'

type Point = { x: number; y: number }
const bounds = (n: number) => Math.min(1, Math.max(0, n))
function position(e: PointerEvent<HTMLCanvasElement>): Point {
  const rect = e.currentTarget.getBoundingClientRect()
  return { x: bounds((e.clientX - rect.left) / rect.width), y: bounds((e.clientY - rect.top) / rect.height) }
}

export function CropEditor({
  source,
  current,
  apply,
  cancel,
}: {
  source: HTMLVideoElement
  current: Crop | null
  apply: (crop: Crop | null) => void
  cancel: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const start = useRef<Point | null>(null)
  const [area, setArea] = useState(current ?? fullFrame)
  const [aspect, setAspect] = useState(1)
  useEffect(() => {
    const canvas = ref.current!
    const detected = phoneSnapshot(source, canvas)
    setAspect(canvas.width / canvas.height)
    setArea(current ?? detected)
  }, [current, source])
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!start.current) return
    const a = start.current,
      b = position(e)
    setArea({
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    })
  }
  const valid = isPortrait(area, aspect)
  return (
    <section className="card crop-card">
      <h2>Frame the phone screen</h2>
      <p>
        Drag across the preview from one corner of the phone display to the opposite corner. Leave out borders
        and window controls.
      </p>
      <div className="crop-stage">
        <div className="crop-image">
          <canvas
            ref={ref}
            aria-label="Draw the phone crop"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              start.current = position(e)
            }}
            onPointerMove={move}
            onPointerUp={(e) => {
              move(e)
              start.current = null
            }}
            onPointerCancel={() => {
              start.current = null
            }}
          />
          <div
            className={'crop-box' + (valid ? '' : ' invalid')}
            style={{
              left: area.x * 100 + '%',
              top: area.y * 100 + '%',
              width: area.width * 100 + '%',
              height: area.height * 100 + '%',
            }}
          />
        </div>
      </div>
      <div className="crop-controls">
        {(['left', 'right', 'top', 'bottom'] as const).map((edge, i) => {
          const value = [area.x, 1 - area.x - area.width, area.y, 1 - area.y - area.height][i]
          return (
            <label key={edge}>
              {edge}
              <input
                type="number"
                min="0"
                max="99"
                step="0.1"
                value={Number((100 * value).toFixed(1))}
                onChange={(e) => {
                  const v = bounds(+e.target.value / 100)
                  const next = { ...area }
                  if (edge === 'left') {
                    next.width += area.x - v
                    next.x = v
                  }
                  if (edge === 'right') next.width = 1 - area.x - v
                  if (edge === 'top') {
                    next.height += area.y - v
                    next.y = v
                  }
                  if (edge === 'bottom') next.height = 1 - area.y - v
                  if (next.width > 0.01 && next.height > 0.01) setArea(next)
                }}
              />
              %
            </label>
          )
        })}
      </div>
      {!valid && <p className="notice">Select a portrait area that includes the CP and all three IV bars.</p>}
      <div className="actions">
        <button className="details" onClick={() => apply(null)}>
          <Scan size={16} />
          Auto crop
        </button>
        <button className="button secondary" onClick={cancel}>
          Cancel
        </button>
        <button className="button primary" disabled={!valid} onClick={() => apply(area)}>
          <Check /> Apply crop
        </button>
      </div>
    </section>
  )
}
