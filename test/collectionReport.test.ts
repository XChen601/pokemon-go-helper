import assert from 'node:assert/strict'
import test from 'node:test'
import { markCollectionLeaders } from '../src/collectionBest'
import { collectionCsv, collectionReport, summarizeCollection } from '../src/collectionReport'
import { bestByLeague, bestPvPokeByLeague, compareFamily, snapshotDate } from '../src/evolutions'
import { byId, type Entry } from '../src/rank'

function ranked(entries: Entry[], include = false) {
  return markCollectionLeaders(entries.map((entry) => {
    const family = compareFamily(entry, 50)
    return {
      entry,
      pokemon: byId.get(entry.id)!,
      family,
      ranks: bestByLeague(family, include),
      pvpokeRanks: bestPvPokeByLeague(family, include),
    }
  }))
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

test('a report preserves order and medals even when the family winner is hidden', () => {
  const rows = ranked([
    { id: 'swampert', ivs: [15, 15, 15] },
    { id: 'mudkip', ivs: [0, 15, 15], cp: 720 },
    { id: 'rattata', ivs: [0, 15, 15] },
  ], true)
  const report = collectionReport([rows[2], rows[1]], true)
  assert.equal(report.levelCap, 50)
  assert.equal(report.includeEvolutions, true)
  assert.equal(report.pvpokeDate, snapshotDate)
  assert.deepEqual(report.pokemon.map((p) => p.id), ['rattata', 'mudkip'])
  const [, mudkip] = report.pokemon
  assert.deepEqual(mudkip.possibleLevels, [25])
  assert.equal(mudkip.ivMedal, false)
  assert.equal(mudkip.great.ivForm, 'Marshtomp')
  assert.equal(mudkip.great.ivRank, 18)
  assert.equal(mudkip.ultra.ivForm, 'Swampert')
  assert.equal(mudkip.ultra.ivRank, 4)
  assert.equal(summarizeCollection([rows[1]]).greatAbove95, 1)
  assert.equal(summarizeCollection([rows[1]]).ultraAbove95, 1)
})

test('unknown CP stays empty and PvPoke can choose a different form than IV rank', () => {
  const entry: Entry = { id: 'mudkip', ivs: [0, 15, 15] }
  const [item] = collectionReport(ranked([entry], true), true).pokemon
  assert.equal(item.cp, null)
  assert.deepEqual(item.possibleLevels, [])
  assert.equal(item.great.ivForm, 'Marshtomp')
  assert.equal(item.great.pvpokeForm, 'Swampert')
  const [base] = collectionReport(ranked([entry]), false).pokemon
  assert.equal(base.great.ivForm, 'Mudkip')
  assert.equal(base.great.pvpokeRank, byId.get(entry.id)!.overall[0] || null)
})

test('an over-cap rank of one contributes no percentile, target or medal', () => {
  const rows = ranked([{ id: 'umbreon', ivs: [0, 15, 15], cp: 1528 }])
  const report = collectionReport(rows, false)
  assert.equal(rows[0].ranks[0].result.rank, 1)
  assert.equal(report.summary.greatAbove95, 0)
  const { great, ultra } = report.pokemon[0]
  assert.equal(great.overCap, true)
  assert.equal(great.ivRank, null)
  assert.equal(great.ivPercentile, null)
  assert.equal(great.targetCP, null)
  assert.equal(great.pvpokeRank, null)
  assert.equal(great.medal, false)
  assert.equal(ultra.overCap, false)
  assert.ok(ultra.ivRank)
})

test('CSV includes one row per save, preserves zeroes, and escapes special characters', () => {
  const report = collectionReport(ranked([
    { id: 'marowak_alolan', ivs: [13, 15, 15], cp: 776 },
    { id: 'rattata', ivs: [0, 0, 0] },
  ]), false)
  const [header, first, second, end] = collectionCsv(report).split('\r\n')
  assert.ok(header.startsWith('\uFEFFPokédex #,Name,Form ID,Types,CP,'))
  assert.equal(first.split(',').length, header.split(',').length)
  assert.match(first, /,776,15,15,13,15,15,95.6,/)
  assert.match(second, /,normal,,,,0,0,0,0,/)
  assert.equal(end, '')
  report.pokemon[0].name = 'A, "B"\nC'
  assert.ok(collectionCsv(report).includes('"A, ""B""\nC"'))
})
