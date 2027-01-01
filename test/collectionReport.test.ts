import assert from 'node:assert/strict'
import test from 'node:test'
import { collectionCsv, collectionReport, summarizeCollection } from '../src/collectionReport'
import { bestByLeague, bestPvPokeByLeague, compareFamily } from '../src/evolutions'
import { byId, type Entry } from '../src/rank'

function ranked(entries: Entry[], include = false) {
  return entries.map((entry) => {
    const family = compareFamily(entry, 50)
    return {
      entry,
      pokemon: byId.get(entry.id)!,
      ranks: bestByLeague(family, include),
      pvpokeRanks: bestPvPokeByLeague(family, include),
    }
  })
}

test('stats count distinct dex numbers and saved copies, keeping zero IVs in the average', () => {
  const rows = ranked([
    { id: 'rattata', ivs: [15, 15, 15] },
    { id: 'rattata_alolan', ivs: [0, 0, 0] },
    { id: 'rattata', ivs: [13, 15, 15] },
  ])
  const summary = summarizeCollection(rows)
  assert.equal(summary.species, 1)
  assert.equal(summary.count, 3)
  assert.equal(summary.averageIVPercent, 65.2)
  assert.equal(summary.perfectIVs, 1)
  assert.equal(summary.overallAbove95, 2)
  assert.equal(summarizeCollection([]).averageIVPercent, null)
})

test('JSON contains only saved details and each league’s best eligible PvPoke form and rank', () => {
  const rows = ranked([{ id: 'mudkip', ivs: [0, 15, 15], cp: 720 }], true)
  assert.deepEqual(collectionReport(rows), {
    pokemon: [{
      name: 'Mudkip',
      form: 'Normal',
      types: ['water'],
      cp: 720,
      ivs: [0, 15, 15],
      ivPercent: 66.7,
      great: { pvpokeForm: 'Marshtomp', pvpokeRank: byId.get('marshtomp')!.overall[0] },
      ultra: { pvpokeForm: 'Swampert', pvpokeRank: byId.get('swampert')!.overall[1] },
    }],
  })
  assert.equal(summarizeCollection(rows).greatAbove95, 1)
  assert.equal(summarizeCollection(rows).ultraAbove95, 1)
})

test('unknown CP stays empty and PvPoke follows the evolution setting independently of IV rank', () => {
  const entry: Entry = { id: 'mudkip', ivs: [0, 15, 15] }
  const rows = ranked([entry], true)
  const [item] = collectionReport(rows).pokemon
  assert.equal(item.cp, null)
  assert.equal(rows[0].ranks[0].pokemon.name, 'Marshtomp')
  assert.equal(item.great.pvpokeForm, 'Swampert')
  assert.equal(item.great.pvpokeRank, byId.get('swampert')!.overall[0])
  const [base] = collectionReport(ranked([entry])).pokemon
  assert.deepEqual(base.great, { pvpokeForm: null, pvpokeRank: null })
})

test('exceeding one league’s cap omits its PvPoke result and excludes it from the summary', () => {
  const rows = ranked([{ id: 'umbreon', ivs: [0, 15, 15], cp: 1528 }])
  assert.equal(rows[0].ranks[0].result.rank, 1)
  assert.equal(summarizeCollection(rows).greatAbove95, 0)
  const { great, ultra } = collectionReport(rows).pokemon[0]
  assert.deepEqual(great, { pvpokeForm: null, pvpokeRank: null })
  assert.deepEqual(ultra, { pvpokeForm: 'Umbreon', pvpokeRank: byId.get('umbreon')!.overall[1] })
})

test('exports separate form labels from names and preserve the selected order', () => {
  const rows = ranked([
    { id: 'rotom_wash', ivs: [0, 12, 10] },
    { id: 'rattata', ivs: [0, 12, 10] },
    { id: 'mr_mime_galarian', ivs: [0, 12, 10] },
    { id: 'maushold_family_of_four', ivs: [0, 12, 10] },
    { id: 'mime_jr', ivs: [0, 12, 10] },
    { id: 'type_null', ivs: [0, 12, 10] },
  ])
  const report = collectionReport([rows[2], rows[0], rows[3], rows[4], rows[5]])
  assert.deepEqual(report.pokemon.map(({ name, form }) => [name, form]), [
    ['Mr. Mime', 'Galarian'],
    ['Rotom', 'Wash'],
    ['Maushold', 'Family of four'],
    ['Mime Jr.', 'Normal'],
    ['Type: Null', 'Normal'],
  ])
})

test('CSV has exactly twelve columns, preserves zeroes and blanks, and escapes special characters', () => {
  const report = collectionReport(ranked([
    { id: 'marowak_alolan', ivs: [13, 14, 15], cp: 774 },
    { id: 'rattata', ivs: [0, 0, 0] },
  ]))
  const [great, ultra] = byId.get('marowak_alolan')!.overall
  assert.deepEqual(collectionCsv(report).split('\r\n'), [
    '\uFEFFName,Form,Type,CP,Attack IV,Defense IV,HP IV,Overall IV %,' +
      'Great League Best PvPoke Evolution,Great League PvPoke Rank,' +
      'Ultra League Best PvPoke Evolution,Ultra League PvPoke Rank',
    `Marowak,Alolan,fire / ghost,774,13,14,15,93.3,Alolan Marowak,${great},Alolan Marowak,${ultra}`,
    'Rattata,Normal,normal,,0,0,0,0,,,,',
    '',
  ])
  report.pokemon[0].name = 'A, "B"\nC'
  assert.ok(collectionCsv(report).includes('"A, ""B""\nC"'))
})
