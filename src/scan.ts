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
  if ((r > 207 && g > 122 && g < 199 && b < 125 && r-g > 43) ||
    (r > 192 && g > 80 && g < 163 && r-g > 53 && Math.abs(b-g) < 40)) return 2
  if (r >= 203 && r <= 239 && Math.abs(r-g) <= 9 && b-r >= -6 && b-r < 16) return 1
  return 0
}

export function readBars({data, width: w, height: h}: Pixels): IVs | undefined {
  const bands: Row[][] = []
  for (let y = Math.floor(h * .38); y < h; y++) {
    let start = -1, end = 0, fill = 0, count = 0, gaps = 0
    for (let x = 0; x < w * .73; x++) {
      const i = 4 * (y * w + x)
      const kind = color(data[i], data[i + 1], data[i + 2])
      if (kind > 0) {
        if (start < 0) start = x
        else if (x > end + 1) gaps++
        if (kind === 2) fill = x - start + 1
        end = x
        count++
      } else if (start >= 0 && x - end > .016 * w) {
        const length = end - start + 1
        if (start < .24*w && length > .24*w && length < .51*w && count > .88*length && gaps >= 2) {
          const prev = bands.at(-1)
          const row = {y, x:start, length, fill}
          if (prev && y <= prev.at(-1)!.y + 2 && Math.abs(prev[0].x-start) < w*.025) prev.push(row)
          else bands.push([row])
          break
        }
        start = -1
        fill = count = gaps = 0
      }
    }
  }
  const rows = bands.filter(b => b.length > w*.006 && b.length < w*.042)
    .map(b => b[Math.floor(b.length/2)])
  for (let i = rows.length-3; i >= 0; i--) {
    const trio = rows.slice(i, i+3)
    const [a,b,c] = trio
    const spacing = (c.y - a.y)/2
    if (spacing < a.length*.20 || spacing > a.length*.34 || Math.abs(b.y-a.y-spacing) > .012*w) continue
    if (!trio.every(r => Math.abs(r.x-a.x) < .014*w && Math.abs(r.length-a.length) < .018*w)) continue
    return trio.map(row => Math.round(15*row.fill/row.length)) as IVs
  }
}

function band(img: Pixels, x1: number, x2: number, y1: number, y2: number, test: Test, min: number, max: number) {
  const {width:w, height:h, data} = img
  let start = -1
  for (let y=Math.max(0,Math.round(y1)); y<Math.min(h,y2); y++) {
    let n = 0
    for (let x=Math.round(w*x1); x<w*x2; x++) {
      const i = 4*(y*w+x)
      if (test(data[i], data[i+1], data[i+2])) n++
    }
    if (n >= min*w && n <= max*w) {
      if (start < 0) start = y
    } else if (start >= 0) {
      if (y-start > w*.007) return { start, end:y }
      start = -1
    }
  }
}

function mask(img: Pixels, x1: number, x2: number, y1: number, y2: number, test: Test): Mask {
  const left = Math.round(x1*img.width), top = Math.max(0,Math.round(y1))
  const width = Math.round(x2*img.width)-left, height = Math.min(img.height,Math.round(y2))-top
  const data = new Uint8ClampedArray(width*height)
  for (let i=0;i<data.length;i++) {
    const p = 4*((top+Math.floor(i/width))*img.width + left+i%width)
    data[i] = test(img.data[p],img.data[p+1],img.data[p+2]) ? 0 : 255
  }
  return {data, width, height}
}

const white: Test = (r,g,b) => r>230 && g>230 && b>230
const teal: Test = (r,g,b) => r<142 && g<157 && b<160 && g>r+5 && b>r+5
const health: Test = (r,g,b) => g>175 && g>r+42 && g>b+10 && b>115
function findName(img: Pixels) {
  const {width:w, height:h} = img
  const hp = band(img,.25,.75,h*.26,h*.69,health,.38,.51)
  const start = hp ? hp.start-.118*w : h*.31
  const end = hp ? hp.start-.012*w : h*.58
  const name = band(img,.21,.79,start,end,teal,.012,.48)
  if (!name) return
  const mid = hp ? hp.start-.062*w : name.start+.026*w
  return {image:mask(img,.09,.91,mid-.05*w,mid+.052*w,teal), mid}
}

function findCP(img: Pixels) {
  const w = img.width
  // CP is printed in smaller letters. Find the taller digits on their own.
  const line = band(img, .40,.65, .012*w,.225*w, white,.003,.154)
  if (!line) return
  let left = .40
  for (let x=Math.round(.36*w); x<.56*w; x++) {
    let pixels = 0
    for (let y=line.start;y<line.start+.017*w;y++) {
      const i = (y*w+x)*4
      if (white(img.data[i],img.data[i+1],img.data[i+2])) pixels++
    }
    if (pixels > 2) { left=x/w-.012; break }
  }
  return mask(img,left,.655,line.start-.014*w,line.start+.076*w,white)
}

// Use visible type medallions as a hint for regional variants with the same name.
const colors: Record<string,number[]> = {
  normal:[174,177,142], fire:[255,184,89], water:[97,158,232], grass:[122,205,113],
  electric:[244,210,73], ice:[116,210,201], fighting:[204,89,82], poison:[167,102,191],
  ground:[209,168,95], flying:[159,185,227], psychic:[237,123,148], bug:[164,192,67],
  rock:[186,163,89], ghost:[128,132,166], dragon:[113,112,217], dark:[108,98,97],
  steel:[159,177,189], fairy:[237,165,203],
}

function matchType(img: Pixels, mid: number, p: Species) {
  const w=img.width
  return p.types.reduce((score,type,i) => {
    const ref=colors[type]
    if (!ref) return score
    const x = Math.round(w*(p.types.length===1 ? .5 : i===0 ? .464 : .567))
    let count=0
    for (let y=Math.round(mid+w*.22); y<mid+w*.30; y+=2) {
      for (let dx=-.03*w; dx<=.03*w; dx+=2) {
        const offset=4*(y*w+x+Math.round(dx))
        if (ref.every((v,k)=>Math.abs(img.data[offset+k]-v)<39)) count++
      }
    }
    return score+count
  },0)
}

function speciesName(p: Species) {
  return normalize(p.name.replace(/^(Alolan|Galarian|Hisuian|Paldean) /,'').split(' (')[0])
}

export async function scan(img: Pixels, recognize: Recognize) {
  const ivs = readBars(img)
  if (!ivs) throw new Error('Couldn’t find all three IV bars. Use the full Pokémon GO appraisal screen, with Attack, Defense and HP visible.')
  const name = findName(img), digits = findCP(img)
  let text = '', cp: number | undefined
  try {
    if (name) text = normalize(await recognize(name.image,false))
    let candidates = species.filter(p => speciesName(p) === text || normalize(p.name) === text)
    if (!candidates.length) {
      // The English appraisal dialogue can contain the original species under a nickname.
      const footer = mask(img,.045,.954,img.height-.36*img.width,img.height,teal)
      const words = normalize(await recognize(footer,false)).match(/this(.+?)was/)
      if (words) candidates = species.filter(p => speciesName(p) === words[1])
    }
    if (digits) {
      const value = Number((await recognize(digits,true)).replace(/\D/g,''))
      if (value >= 10 && value < 10000) cp = value
    }
    const matching = cp ? candidates.filter(p => currentLevel(p,{ivs,cp}) !== undefined) : []
    const forms = (matching.length ? matching : candidates)
      .map(p => ({ p, score: name ? matchType(img,name.mid,p) : 0 }))
      .sort((a,b) => b.score-a.score)
    const ambiguous = forms.length>1 && forms[0].score-forms[1].score < 65
    return { id:forms[0]?.p.id ?? '', ivs, cp, review: !forms.length || ambiguous || (!!cp && !matching.length) }
  } catch {
    // Keep readable IVs even if the local OCR engine is unavailable.
    return {id:'', ivs, cp, review:true}
  }
}
