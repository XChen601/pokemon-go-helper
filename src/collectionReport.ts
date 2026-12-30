import { snapshotDate, type bestByLeague, type Family, type PvPokeRank } from './evolutions'
import { ivPercentValue, ivTotal, type Entry, type Species } from './rank'

// Use the same ranked results as the collection, including its full-family medals.
export type ReportRow = {
  entry: Entry
  pokemon: Species
  family: Pick<Family, 'levels'>
  ranks: ReturnType<typeof bestByLeague>
  pvpokeRanks: (PvPokeRank | undefined)[]
  leaders: { iv: boolean; great: boolean; ultra: boolean }
}

export function summarizeCollection(rows: readonly ReportRow[]) {
  const above95 = (index: number) => rows.filter(({ ranks }) => {
    const { overCap, percentile } = ranks[index].result
    return !overCap && percentile > 95
  }).length
  const sum = rows.reduce((total, { entry }) => total + ivPercentValue(entry.ivs), 0)
  return {
    count: rows.length,
    species: new Set(rows.map(({ pokemon }) => pokemon.dex)).size,
    averageIVPercent: rows.length ? Number((sum / rows.length).toFixed(1)) : null,
    perfectIVs: rows.filter(({ entry }) => ivTotal(entry.ivs) === 45).length,
    overallAbove95: rows.filter(({ entry }) => ivPercentValue(entry.ivs) > 95).length,
    greatAbove95: above95(0),
    ultraAbove95: above95(1),
  }
}

function leagueData(row: ReportRow, index: number) {
  const { result, pokemon } = row.ranks[index]
  const standing = row.pvpokeRanks[index]
  return {
    overCap: result.overCap,
    ivForm: result.overCap ? null : pokemon.name,
    ivRank: result.overCap ? null : result.rank,
    ivPercentile: result.overCap ? null : Number(result.percentile.toFixed(3)),
    targetCP: result.overCap ? null : result.cp,
    targetLevel: result.overCap ? null : result.level,
    pvpokeForm: standing?.pokemon.name ?? null,
    pvpokeRank: standing?.rank ?? null,
    medal: index === 0 ? row.leaders.great : row.leaders.ultra,
  }
}

export function collectionReport(rows: readonly ReportRow[], includeEvolutions: boolean) {
  return {
    levelCap: rows[0]?.ranks[0].result.max,
    includeEvolutions,
    pvpokeDate: snapshotDate,
    summary: summarizeCollection(rows),
    pokemon: rows.map((row) => {
      const { entry, pokemon, family, leaders } = row
      return {
        id: entry.id,
        dex: pokemon.dex,
        name: pokemon.name,
        types: pokemon.types,
        cp: Number.isFinite(entry.cp) ? entry.cp : null,
        possibleLevels: family.levels,
        ivs: entry.ivs,
        ivPercent: Number(ivPercentValue(entry.ivs).toFixed(1)),
        ivMedal: leaders.iv,
        great: leagueData(row, 0),
        ultra: leagueData(row, 1),
      }
    }),
  }
}

function leagueColumns(league: string, data: ReturnType<typeof leagueData>) {
  return {
    [league + ' over cap']: data.overCap,
    [league + ' IV form']: data.ivForm,
    [league + ' IV rank']: data.ivRank,
    [league + ' IV percentile']: data.ivPercentile,
    [league + ' target CP']: data.targetCP,
    [league + ' target level']: data.targetLevel,
    [league + ' PvPoke form']: data.pvpokeForm,
    [league + ' PvPoke rank']: data.pvpokeRank,
    [league + ' medal']: data.medal,
  }
}

function csvCell(value: string | number | boolean | null | undefined) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}

export function collectionCsv(report: ReturnType<typeof collectionReport>) {
  const lines: string[] = []
  for (const item of report.pokemon) {
    const row = {
      'Pokédex #': item.dex,
      Name: item.name,
      'Form ID': item.id,
      Types: item.types.join(' / '),
      CP: item.cp,
      'Min estimated level': item.possibleLevels[0],
      'Max estimated level': item.possibleLevels.at(-1),
      'Attack IV': item.ivs[0],
      'Defense IV': item.ivs[1],
      'HP IV': item.ivs[2],
      'Overall IV %': item.ivPercent,
      'Overall IV medal': item.ivMedal,
      ...leagueColumns('Great League', item.great),
      ...leagueColumns('Ultra League', item.ultra),
      'Level cap': report.levelCap,
      'Include evolutions': report.includeEvolutions,
      'PvPoke date': report.pvpokeDate,
    }
    if (!lines.length) lines.push(Object.keys(row).map(csvCell).join(','))
    lines.push(Object.values(row).map(csvCell).join(','))
  }
  // BOM lets Excel recognize UTF-8 Pokémon names when opening the file directly.
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}
