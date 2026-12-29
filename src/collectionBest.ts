import { evolutionFamilyId } from './evolutions'
import { ivPercentValue, ivTotal, type Entry, type Result } from './rank'

type RankedRow = {
  entry: Entry
  ranks: readonly { result: Pick<Result, 'percentile' | 'overCap'> }[]
}

const metrics = ['iv', 'great', 'ultra'] as const
type Metric = (typeof metrics)[number]
type Winner = { score: number; index: number }

export function collectionHighlight({ entry, ranks }: RankedRow, enabled: boolean) {
  if (!enabled) return
  const overall = ivPercentValue(entry.ivs) > 95
  const league = ranks.some(({ result }) => !result.overCap && result.percentile > 95)
  if (overall && league) return 'Overall & league IV >95%'
  if (overall) return 'Overall IV >95%'
  if (league) return 'League IV >95%'
}

function scores({ entry, ranks }: RankedRow) {
  return {
    // Comparing the IV sum avoids rounding the displayed percentage.
    iv: ivTotal(entry.ivs),
    great: ranks[0].result.overCap ? -Infinity : ranks[0].result.percentile,
    ultra: ranks[1].result.overCap ? -Infinity : ranks[1].result.percentile,
  }
}

// Rows arrive in newest-first saved order, so the first entry with the top score wins a tie.
export function markCollectionLeaders<T extends RankedRow>(rows: readonly T[]) {
  const winners = new Map<string, Partial<Record<Metric, Winner>>>()
  for (const [index, row] of rows.entries()) {
    const family = evolutionFamilyId(row.entry.id)
    const best = winners.get(family) ?? {}
    const own = scores(row)
    for (const metric of metrics) {
      if (own[metric] > (best[metric]?.score ?? -Infinity)) {
        best[metric] = { score: own[metric], index }
      }
    }
    winners.set(family, best)
  }

  return rows.map((row, index) => {
    const best = winners.get(evolutionFamilyId(row.entry.id))!
    return {
      ...row,
      leaders: {
        iv: best.iv?.index === index,
        great: best.great?.index === index,
        ultra: best.ultra?.index === index,
      },
    }
  })
}
