import { evolutionFamilyId } from './evolutions'
import { byId, ivTotal, type Entry, type Result } from './rank'

export type CollectionSort = 'recent' | 'name' | 'cp' | 'iv' | 'copies' | 'great' | 'ultra' | 'pvpokeGreat' | 'pvpokeUltra'
export type SortDirection = 'asc' | 'desc'

type SortableRow = {
  entry: Entry
  pokemon: { name: string }
  ranks: { result: Pick<Result, 'percentile' | 'overCap'> }[]
  pvpokeRanks: readonly ({ rank: number } | undefined)[]
}

export function defaultSortDirection(sort: CollectionSort): SortDirection {
  return sort === 'name' || sort === 'pvpokeGreat' || sort === 'pvpokeUltra' ? 'asc' : 'desc'
}

// Count only actual saved entries, optionally grouping all stages of an evolution family.
// Return the total for each saved form ID so every entry can display its group's count.
export function countSpeciesCopies(
  entries: readonly Pick<Entry, 'id'>[],
  includeEvolutions = false,
): Map<string, number> {
  const counts = new Map<string, number>()
  const groupId = includeEvolutions ? evolutionFamilyId : (id: string) => id
  for (const { id } of entries) {
    const group = groupId(id)
    counts.set(group, (counts.get(group) ?? 0) + 1)
  }
  return includeEvolutions
    ? new Map(entries.map(({ id }) => [id, counts.get(groupId(id))!]))
    : counts
}

export function sortCollection<T extends SortableRow>(
  rows: readonly T[],
  sort: CollectionSort,
  direction: SortDirection,
  copyCounts?: ReadonlyMap<string, number>,
  includeEvolutions = false,
): T[] {
  const sorted = [...rows]
  const order = direction === 'asc' ? 1 : -1

  // The collection is stored newest first; reversing the display does not change saved order.
  if (sort === 'recent') return direction === 'asc' ? sorted.reverse() : sorted

  if (sort === 'name') {
    return sorted.sort((a, b) => order * a.pokemon.name.localeCompare(b.pokemon.name))
  }

  if (sort === 'cp') {
    return sorted.sort((a, b) => {
      const first = a.entry.cp
      const second = b.entry.cp
      // Unknown CP stays last in either direction.
      if (!first) return second ? 1 : 0
      if (!second) return -1
      return order * (first - second)
    })
  }

  if (sort === 'iv') {
    return sorted.sort((a, b) => order * (ivTotal(a.entry.ivs) - ivTotal(b.entry.ivs)))
  }

  if (sort === 'copies') {
    const counts = copyCounts ?? countSpeciesCopies(rows.map(({ entry }) => entry), includeEvolutions)
    return sorted.sort((a, b) => {
      const first = counts.get(a.entry.id) ?? 0
      const second = counts.get(b.entry.id) ?? 0
      if (first !== second) return order * (first - second)
      if (includeEvolutions) {
        // Use the family representative for equal-count groups so their stages never interleave.
        const firstFamily = evolutionFamilyId(a.entry.id)
        const secondFamily = evolutionFamilyId(b.entry.id)
        if (firstFamily !== secondFamily) {
          return (byId.get(firstFamily)?.name ?? firstFamily).localeCompare(byId.get(secondFamily)?.name ?? secondFamily) ||
            firstFamily.localeCompare(secondFamily)
        }
      }
      // Keep each form together, even when several forms have the same number of copies.
      // Entries within a form keep their saved order.
      return a.pokemon.name.localeCompare(b.pokemon.name) || a.entry.id.localeCompare(b.entry.id)
    })
  }

  if (sort === 'pvpokeGreat' || sort === 'pvpokeUltra') {
    const i = sort === 'pvpokeGreat' ? 0 : 1
    return sorted.sort((a, b) => {
      const first = a.pvpokeRanks[i]?.rank
      const second = b.pvpokeRanks[i]?.rank
      if (first === undefined) return second === undefined ? 0 : 1
      if (second === undefined) return -1
      return order * (first - second)
    })
  }

  const i = sort === 'great' ? 0 : 1
  return sorted.sort((a, b) => {
    const first = a.ranks[i].result
    const second = b.ranks[i].result
    // Over-cap entries have no displayed percentile, so keep them last in either direction.
    return Number(first.overCap) - Number(second.overCap) || order * (first.percentile - second.percentile)
  })
}
