import snapshot from './data/leagues.json'
import { atLevel, byId, leagues, rankIVs, type Entry, type MaxLevel, type Species } from './rank'

type Branch = { id: string; gender?: string }
export const branches: Record<string, Branch[]> = snapshot.evolutions
export const snapshotDate = snapshot.date
export const overallCounts = snapshot.counts

function buildFamilyIds() {
  const neighbors = new Map<string, string[]>()
  for (const [parent, children] of Object.entries(branches)) {
    for (const { id: child } of children) {
      if (!neighbors.has(parent)) neighbors.set(parent, [])
      if (!neighbors.has(child)) neighbors.set(child, [])
      neighbors.get(parent)!.push(child)
      neighbors.get(child)!.push(parent)
    }
  }

  // Follow links in both directions so branches share a family even without a saved ancestor.
  const ids = new Map<string, string>()
  for (const start of neighbors.keys()) {
    if (ids.has(start)) continue
    const family = [start]
    ids.set(start, start)
    for (const id of family) {
      for (const next of neighbors.get(id)!) {
        if (ids.has(next)) continue
        ids.set(next, start)
        family.push(next)
      }
    }
  }
  return ids
}

const familyIds = buildFamilyIds()
export const evolutionFamilyId = (id: string) => familyIds.get(id) ?? id

// Walk forward only. Regional forms are separate graph nodes, not interchangeable dex numbers.
export function evolutionPaths(entry: Entry) {
  const paths: (Branch & { via?: string })[] = [{ id: entry.id }]
  const seen = new Set([entry.id])
  for (const stage of paths) {
    for (const next of branches[stage.id] ?? []) {
      if (seen.has(next.id)) continue
      if (stage.id === 'tyrogue') {
        const stat = ['hitmonlee', 'hitmonchan', 'hitmontop'].indexOf(next.id)
        if (entry.ivs[stat] !== Math.max(...entry.ivs)) continue
      }
      paths.push({ ...next, via: stage.id === entry.id ? undefined : stage.id })
      seen.add(next.id)
    }
  }
  return paths
}

export function compareFamily(entry: Entry, max: MaxLevel) {
  const base = byId.get(entry.id)!
  const levels: number[] = []
  if (entry.cp) {
    for (let level = 1; level <= 51; level += 0.5) {
      const { cp } = atLevel(base.stats, entry.ivs, level)
      if (cp === entry.cp) levels.push(level)
      if (cp > entry.cp) break
    }
  }
  const rows = evolutionPaths(entry).map((path) => {
    const pokemon = byId.get(path.id)!
    const estimates = levels.map((level) => atLevel(pokemon.stats, entry.ivs, level).cp)
    const cp = path.id === entry.id ? entry.cp : estimates[0]
    const high = estimates.at(-1) ?? cp
    const form: Entry = { id: path.id, ivs: entry.ivs, cp }
    const results = leagues.map((limit) => rankIVs(form, limit, max))
    return { pokemon, form, results, high, via: path.via, gender: path.gender }
  })
  return { rows, levels }
}
export type Family = ReturnType<typeof compareFamily>

// A high theoretical rank isn't actionable if evolution alone passes the CP limit.
// Prefer the starting Pokémon in a tie, or when no stage can enter the league.
export function bestByLeague({ rows }: Family, includeEvolutions: boolean) {
  return leagues.map((cap, index) => {
    const eligible = includeEvolutions ? rows.filter((r) => !r.high || r.high <= cap) : []
    const winner = eligible.reduce(
      (best, row) => (row.results[index].rank < best.results[index].rank ? row : best),
      eligible[0] ?? rows[0],
    )
    return { pokemon: winner.pokemon, form: winner.form, result: winner.results[index] }
  })
}

export type PvPokeRank = { pokemon: Species; rank: number }

export function bestPvPokeByLeague({ rows }: Family, includeEvolutions: boolean) {
  const candidates = includeEvolutions ? rows : rows.slice(0, 1)
  return leagues.map((cap, index) => {
    let best: PvPokeRank | undefined
    for (const { pokemon, high } of candidates) {
      const rank = pokemon.overall[index]
      if (rank && (!high || high <= cap) && (!best || rank < best.rank)) best = { pokemon, rank }
    }
    return best
  })
}
