import multipliers from './data/multipliers.json'
import data from './data/species.json'

export type Species = (typeof data)[number]
export const species = data
export const byId = new Map(species.map((p) => [p.id, p]))
export type IVs = [number, number, number]
export type Entry = { id: string; ivs: IVs; cp?: number }
export type League = 1500 | 2500
export type MaxLevel = 40 | 50 | 51
export const leagues: League[] = [1500, 2500]
export const leagueNames = { 1500: 'Great League', 2500: 'Ultra League' }
export const format = (n: number) => n.toLocaleString('en-US')
export const example: Entry = { id: 'totodile', cp: 845, ivs: [0, 15, 10] }
export const entryKey = ({ id, ivs, cp }: Entry) => [id, ...ivs, cp].join('/')
export const ivTotal = (ivs: IVs) => ivs[0] + ivs[1] + ivs[2]
export const ivPercentValue = (ivs: IVs) => (ivTotal(ivs) / 45) * 100
export const ivPercent = (ivs: IVs) => Number(ivPercentValue(ivs).toFixed(1)) + '%'
export const formatPercentile = (p: number) =>
  (p > 99.9 && p < 100 ? '>99.9' : Number(p.toFixed(1))) + '%'

export function atLevel(base: number[], ivs: IVs, level: number) {
  const m = multipliers[2 * (level - 1)]
  const a = base[0] + ivs[0],
    d = base[1] + ivs[1],
    h = base[2] + ivs[2]
  const cp = Math.max(10, Math.floor((a * Math.sqrt(d * h) * m * m) / 10))
  const hp = Math.max(10, Math.floor(h * m))
  return { cp, hp, atk: a * m, def: d * m, product: a * d * hp * m * m, level, ivs }
}

// CP is monotone in the half-level index. Find the last level under the limit.
function target(base: number[], ivs: IVs, cap: number, max: MaxLevel) {
  const factor = ((base[0] + ivs[0]) * Math.sqrt((base[1] + ivs[1]) * (base[2] + ivs[2]))) / 10
  let lo = 0,
    hi = 2 * (max - 1)
  while (lo < hi) {
    const i = Math.ceil((lo + hi) / 2)
    const m = multipliers[i]
    if (factor * m * m < cap + 1) lo = i
    else hi = i - 1
  }
  return atLevel(base, ivs, 1 + lo / 2)
}

export function currentLevel(p: Species, { cp, ivs }: Pick<Entry, 'cp' | 'ivs'>) {
  if (!cp) return
  for (let level = 1; level <= 51; level += 0.5) {
    const stats = atLevel(p.stats, ivs, level)
    if (stats.cp === cp) return level
    if (stats.cp > cp) break
  }
}

export function rankIVs(entry: Entry, cap: League, max: MaxLevel) {
  const base = byId.get(entry.id)!.stats
  const own = target(base, entry.ivs, cap, max)
  let best = own,
    higher = 0,
    tied = 0
  for (let n = 0; n < 4096; n++) {
    const result = target(base, [n >> 8, (n >> 4) & 15, n & 15], cap, max)
    if (result.product > own.product) higher++
    if (result.product === own.product) tied++
    if (result.product > best.product || (result.product === best.product && result.cp > best.cp))
      best = result
  }
  const rank = higher + 1
  return {
    ...own,
    rank,
    tied,
    cap,
    max,
    best,
    percentile: ((4096 - rank) / 4095) * 100,
    relative: (100 * own.product) / best.product,
    overCap: !!entry.cp && entry.cp > cap,
  }
}
export type Result = ReturnType<typeof rankIVs>

export function normalize(name: string) {
  return name
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

export function findSpecies(query: string) {
  const q = normalize(query)
  if (!q) return species
  const exact = [],
    starts = [],
    rest = []
  for (const p of species) {
    const name = normalize(p.name)
    if (name === q || String(p.dex) === q.replace(/^0+/, '')) exact.push(p)
    else if (name.startsWith(q) || normalize(p.id).startsWith(q)) starts.push(p)
    else if (name.includes(q) || normalize(p.id).includes(q)) rest.push(p)
  }
  return [...exact, ...starts, ...rest]
}
