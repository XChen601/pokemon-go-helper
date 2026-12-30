import { currentLevel, normalize, species, type IVs, type Species } from './rank'

export type Pixels = { width: number; height: number; data: Uint8Array | Uint8ClampedArray }
export type Mask = { width: number; height: number; data: Uint8ClampedArray }
export type Recognize = (image: Mask, digits: boolean) => Promise<string>
export const scanWidth = 900
type Row = { y: number; x: number; length: number; fill: number }
type Test = (r: number, g: number, b: number) => boolean

// Bars contain orange or red points, unfilled grey points, and two white dividers.
// Locate three equally spaced rows instead of assuming an exact phone aspect ratio.
function color(r: number, g: number, b: number) {
  if (
    (r > 207 && g > 122 && g < 199 && b < 125 && r - g > 43) ||
    (r > 192 && g > 80 && g < 163 && r - g > 53 && Math.abs(b - g) < 40)
  )
    return 2
  // A cast can expand the video's luminance range. The empty track in
  // AirDroid is around (247,245,246), only a few shades below white.
  if (r >= 203 && r <= 249 && Math.abs(r - g) <= 9 && b - r >= -6 && b - r < 16) return 1
  return 0
}

export function measureBars({ data, width: w, height: h }: Pixels) {
  const bands: Row[][] = []
  for (let y = Math.floor(h * 0.38); y < h; y++) {
    let start = -1,
      end = 0,
      fill = 0,
      count = 0,
      gaps = 0
    for (let x = 0; x < w * 0.73; x++) {
      const i = 4 * (y * w + x)
      const kind = color(data[i], data[i + 1], data[i + 2])
      if (kind > 0) {
        // Ignore compression speckles before the first colored segment.
        if (start < 0 || (kind === 2 && !fill && x > end + 1)) {
          start = x
          count = gaps = 0
        } else if (x > end + 1) gaps++
        if (kind === 2) fill = x - start + 1
        end = x
        count++
      } else if (start >= 0 && x - end > (fill && end === start + fill - 1 ? 0.025 : 0.016) * w) {
        const length = end - start + 1
        if (
          start < 0.24 * w &&
          length > 0.24 * w &&
          length < 0.51 * w &&
          count > 0.85 * length &&
          gaps >= 2
        ) {
          const prev = bands.at(-1)
          const row = { y, x: start, length, fill }
          if (prev && y <= prev.at(-1)!.y + 2 && Math.abs(prev[0].x - start) < w * 0.025) prev.push(row)
          else bands.push([row])
          break
        }
        start = -1
        fill = count = gaps = 0
      }
    }
  }
  const rows = bands
    .filter((b) => b.length > w * 0.006 && b.length < w * 0.042)
    .map((b) => b[Math.floor(b.length / 2)])
  for (let i = rows.length - 3; i >= 0; i--) {
    const trio = rows.slice(i, i + 3)
    const [a, b, c] = trio
    const spacing = (c.y - a.y) / 2
    if (spacing < a.length * 0.2 || spacing > a.length * 0.34 || Math.abs(b.y - a.y - spacing) > 0.012 * w)
      continue
    if (!trio.every((r) => Math.abs(r.x - a.x) < 0.014 * w && Math.abs(r.length - a.length) < 0.018 * w))
      continue
    const fills = trio.map((row) => (15 * row.fill) / row.length)
    return { ivs: fills.map(Math.round) as IVs, fills }
  }
}

export function readBars(img: Pixels): IVs | undefined {
  return measureBars(img)?.ivs
}

function band(
  img: Pixels,
  x1: number,
  x2: number,
  y1: number,
  y2: number,
  test: Test,
  min: number,
  max: number,
) {
  const { width: w, height: h, data } = img
  let start = -1
  for (let y = Math.max(0, Math.round(y1)); y < Math.min(h, y2); y++) {
    let n = 0
    for (let x = Math.round(w * x1); x < w * x2; x++) {
      const i = 4 * (y * w + x)
      if (test(data[i], data[i + 1], data[i + 2])) n++
    }
    if (n >= min * w && n <= max * w) {
      if (start < 0) start = y
    } else if (start >= 0) {
      if (y - start > w * 0.007) return { start, end: y }
      start = -1
    }
  }
}

function mask(img: Pixels, x1: number, x2: number, y1: number, y2: number, test: Test) {
  const left = Math.round(x1 * img.width),
    top = Math.max(0, Math.round(y1))
  const width = Math.round(x2 * img.width) - left,
    height = Math.min(img.height, Math.round(y2)) - top
  const data = new Uint8ClampedArray(width * height)
  for (let y = 0; y < height; y++) {
    let p = 4 * ((top + y) * img.width + left)
    for (let x = 0; x < width; x++, p += 4) {
      data[y * width + x] = test(img.data[p], img.data[p + 1], img.data[p + 2]) ? 0 : 255
    }
  }
  return { data, width, height, left, top }
}

export function equalMasks(a: Mask, b: Mask) {
  if (a.width !== b.width || a.height !== b.height) return false
  for (let i = 0; i < a.data.length; i++) {
    if (a.data[i] !== b.data[i]) return false
  }
  return true
}

const white: Test = (r, g, b) => r > 230 && g > 230 && b > 230
const teal: Test = (r, g, b) => r < 142 && g < 157 && b < 160 && g > r + 5 && b > r + 5
const health: Test = (r, g, b) => g > 175 && g > r + 42 && g > b + 10 && b > 115

// The full HP line moves with the name and CP, but the appraisal bars
// stay in place. Only use a complete, half-screen line as a position cue.
function healthOffset({ data, width }: Pixels, row: number) {
  let first = -1, last = -1
  for (let x = 0; x < width; x++) {
    const i = 4 * (row * width + x)
    if (health(data[i], data[i + 1], data[i + 2])) {
      if (first < 0) first = x
      last = x
    } else if (first >= 0 && x - last > 3) {
      if (last - first >= 0.48 * width) break
      first = -1
    }
  }
  if (first < 0 || last - first < 0.48 * width || last - first > 0.52 * width) return
  return (first + last + 1) / (2 * width) - 0.5
}

function findName(img: Pixels) {
  const { width: w, height: h } = img
  const hp = band(img, 0.25, 0.75, h * 0.26, h * 0.69, health, 0.38, 0.51)
  const start = hp ? hp.start - 0.118 * w : h * 0.31
  const end = hp ? hp.start - 0.012 * w : h * 0.58
  const name = band(img, 0.21, 0.79, start, end, teal, 0.012, 0.48)
  if (!name) return
  const mid = hp ? hp.start - 0.062 * w : name.start + 0.026 * w
  return { image: mask(img, 0.09, 0.91, mid - 0.05 * w, mid + 0.052 * w, teal), mid, hp }
}

function findCP(img: Pixels, ink: Test = white) {
  const w = img.width
  // CP is printed in smaller letters. Find the taller digits on their own.
  const line = band(img, 0.4, 0.65, 0.012 * w, 0.225 * w, ink, 0.003, 0.154)
  if (!line) return
  let left = 0.4
  for (let x = Math.round(0.36 * w); x < 0.56 * w; x++) {
    let pixels = 0
    for (let y = line.start; y < line.start + 0.017 * w; y++) {
      const i = (y * w + x) * 4
      if (ink(img.data[i], img.data[i + 1], img.data[i + 2])) pixels++
    }
    if (pixels > 2) {
      left = x / w - 0.012
      // A leading 4 can extend well to the left of its top stroke. Walk
      // back to the gap after the smaller CP label before cutting the mask.
      for (let col = x; col > x - w * 0.055; col--) {
        let occupied = false
        for (let y = line.start; y < line.end; y++) {
          const i = 4 * (y * w + col)
          if (ink(img.data[i], img.data[i + 1], img.data[i + 2])) {
            occupied = true
            break
          }
        }
        if (!occupied) break
        left = Math.min(left, (col - 1) / w)
      }
      break
    }
  }
  return mask(img, left, 0.655, line.start - 0.014 * w, line.start + 0.076 * w, ink)
}

// Measure contrast across the edges of the actual letters, ignoring the
// animated background. Sharper frames have a larger change at each edge.
function edgeContrast(img: Pixels, region?: ReturnType<typeof mask>) {
  if (!region) return 0
  const { data, width, left, top } = region
  let edges = 0, contrast = 0
  for (let i = 1; i < data.length; i++) {
    if (data[i] === data[i - 1] || i % width === 0) continue
    const p = 4 * ((top + Math.floor(i / width)) * img.width + left + (i % width))
    contrast += Math.abs(img.data[p + 1] - img.data[p - 3])
    edges++
  }
  return edges ? contrast / edges : 0
}

export function textMasks(img: Pixels) {
  const label = findName(img), name = label?.image, cp = findCP(img)
  const hp = label?.hp
  const offset = hp && healthOffset(img, Math.floor((hp.start + hp.end) / 2))
  return { name, cp, offset, contrast: edgeContrast(img, name) + edgeContrast(img, cp) }
}

// Use visible type medallions as a hint for regional variants with the same name.
const colors: Record<string, number[]> = {
  normal: [174, 177, 142],
  fire: [255, 184, 89],
  water: [97, 158, 232],
  grass: [122, 205, 113],
  electric: [244, 210, 73],
  ice: [116, 210, 201],
  fighting: [204, 89, 82],
  poison: [167, 102, 191],
  ground: [209, 168, 95],
  flying: [159, 185, 227],
  psychic: [237, 123, 148],
  bug: [164, 192, 67],
  rock: [186, 163, 89],
  ghost: [128, 132, 166],
  dragon: [113, 112, 217],
  dark: [108, 98, 97],
  steel: [159, 177, 189],
  fairy: [237, 165, 203],
}

function matchType(img: Pixels, mid: number, p: Species) {
  const w = img.width
  return p.types.reduce((score, type, i) => {
    const ref = colors[type]
    if (!ref) return score
    const x = Math.round(w * (p.types.length === 1 ? 0.5 : i === 0 ? 0.464 : 0.567))
    let count = 0
    for (let y = Math.round(mid + w * 0.22); y < mid + w * 0.3; y += 2) {
      for (let dx = -0.03 * w; dx <= 0.03 * w; dx += 2) {
        const offset = 4 * (y * w + x + Math.round(dx))
        if (ref.every((v, k) => Math.abs(img.data[offset + k] - v) < 39)) count++
      }
    }
    return score + count
  }, 0)
}

function speciesName(p: Species) {
  return normalize(p.name.replace(/^(Alolan|Galarian|Hisuian|Paldean) /, '').split(' (')[0])
}

export async function scan(img: Pixels, recognize: Recognize, ivs = readBars(img)) {
  if (!ivs)
    throw new Error(
      'Couldn’t find all three IV bars. Use the full Pokémon GO appraisal screen, with Attack, Defense and HP visible.',
    )
  const name = findName(img),
    digits = findCP(img)
  let text = '',
    cp: number | undefined
  try {
    if (name) text = normalize(await recognize(name.image, false))
    let candidates = species.filter((p) => speciesName(p) === text || normalize(p.name) === text)
    if (!candidates.length) {
      // The English appraisal dialogue can contain the original species under a nickname.
      const footer = mask(img, 0.045, 0.954, img.height - 0.36 * img.width, img.height, teal)
      const words = normalize(await recognize(footer, false)).match(/this(.+?)was/)
      if (words) candidates = species.filter((p) => speciesName(p) === words[1])
    }
    if (digits) {
      const value = Number((await recognize(digits, true)).replace(/\D/g, ''))
      if (value >= 10 && value < 10000) cp = value
    }
    let matching = cp ? candidates.filter((p) => currentLevel(p, { ivs, cp }) !== undefined) : []
    // Compressed video can lose the thin strokes of white CP digits. Only
    // accept a second reading if it agrees with a possible species level.
    if (candidates.length && !matching.length) {
      const softer = findCP(img, (r, g, b) => r > 200 && g > 200 && b > 200)
      if (softer && (!digits || !equalMasks(digits, softer))) {
        const retry = Number((await recognize(softer, true)).replace(/\D/g, ''))
        matching = candidates.filter((p) => currentLevel(p, { ivs, cp: retry }) !== undefined)
        if (matching.length) cp = retry
      }
    }
    const forms = (matching.length ? matching : candidates)
      .map((p) => ({ p, score: name ? matchType(img, name.mid, p) : 0 }))
      .sort((a, b) => b.score - a.score)
    const ambiguous = forms.length > 1 && forms[0].score - forms[1].score < 65
    return {
      id: forms[0]?.p.id ?? '',
      ivs,
      cp,
      review: !forms.length || ambiguous || (!!cp && !matching.length),
    }
  } catch {
    // Keep readable IVs even if the local OCR engine is unavailable.
    return { id: '', ivs, cp, review: true }
  }
}
