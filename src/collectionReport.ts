import type { bestByLeague, PvPokeRank } from './evolutions'
import { ivPercentValue, ivTotal, type Entry, type Species } from './rank'

// Use the same eligible forms and ranks as the collection.
export type ReportRow = {
  entry: Entry
  pokemon: Species
  ranks: ReturnType<typeof bestByLeague>
  pvpokeRanks: (PvPokeRank | undefined)[]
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

function nameAndForm(name: string) {
  const regional = /^(Alolan|Galarian|Hisuian|Paldean) (.+)$/.exec(name)
  if (regional) return { name: regional[2], form: regional[1] }

  // The snapshot also uses parentheses for parts of these two species names.
  if (name === 'Mime (Jr)') return { name: 'Mime Jr.', form: 'Normal' }
  if (name === 'Type (Null)') return { name: 'Type: Null', form: 'Normal' }
  const variant = /^(.+) \((.+)\)$/.exec(name)
  if (variant) return { name: variant[1], form: variant[2] }

  // Some newer forms use labels such as Maushold_family_of_four.
  const [base, ...words] = name.split('_')
  const form = words.join(' ')
  return { name: base, form: form ? form[0].toUpperCase() + form.slice(1) : 'Normal' }
}

function leagueData(standing: PvPokeRank | undefined) {
  return {
    pvpokeForm: standing?.pokemon.name ?? null,
    pvpokeRank: standing?.rank ?? null,
  }
}

export function collectionReport(rows: readonly ReportRow[]) {
  return {
    pokemon: rows.map(({ entry, pokemon, pvpokeRanks }) => ({
      ...nameAndForm(pokemon.name),
      types: pokemon.types,
      cp: Number.isFinite(entry.cp) ? entry.cp : null,
      ivs: entry.ivs,
      ivPercent: Number(ivPercentValue(entry.ivs).toFixed(1)),
      great: leagueData(pvpokeRanks[0]),
      ultra: leagueData(pvpokeRanks[1]),
    })),
  }
}

function csvCell(value: string | number | null | undefined) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}

export function collectionCsv(report: ReturnType<typeof collectionReport>) {
  const lines: string[] = []
  for (const item of report.pokemon) {
    const row = {
      Name: item.name,
      Form: item.form,
      Type: item.types.join(' / '),
      CP: item.cp,
      'Attack IV': item.ivs[0],
      'Defense IV': item.ivs[1],
      'HP IV': item.ivs[2],
      'Overall IV %': item.ivPercent,
      'Great League Best PvPoke Evolution': item.great.pvpokeForm,
      'Great League PvPoke Rank': item.great.pvpokeRank,
      'Ultra League Best PvPoke Evolution': item.ultra.pvpokeForm,
      'Ultra League PvPoke Rank': item.ultra.pvpokeRank,
    }
    if (!lines.length) lines.push(Object.keys(row).map(csvCell).join(','))
    lines.push(Object.values(row).map(csvCell).join(','))
  }
  // BOM lets Excel recognize UTF-8 Pokémon names when opening the file directly.
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}
