import assert from 'node:assert/strict'
import test from 'node:test'
import { collectionHighlight, highIVSource, markCollectionLeaders } from '../src/collectionBest'
import { bestByLeague, compareFamily } from '../src/evolutions'
import { formatPercentile, type Entry, type IVs } from '../src/rank'

function row(id: string, ivs: IVs, great: number, ultra: number, greatOverCap = false, ultraOverCap = false) {
  return {
    entry: { id, ivs },
    ranks: [
      { result: { percentile: great, overCap: greatOverCap } },
      { result: { percentile: ultra, overCap: ultraOverCap } },
    ],
  }
}

const flags = (iv: boolean, great: boolean, ultra: boolean) => ({ iv, great, ultra })

test('overall IV and either eligible league independently qualify for the >95% filter', () => {
  assert.equal(highIVSource(row('swampert', [13, 15, 15], 60, 80)), 'overall')
  assert.equal(highIVSource(row('swampert', [13, 15, 15], 99, 99, true, true)), 'overall')
  assert.equal(highIVSource(row('swampert', [0, 15, 15], 95.01, 70)), 'league')
  assert.equal(highIVSource(row('swampert', [0, 15, 15], 70, 99)), 'league')
  assert.equal(highIVSource(row('swampert', [12, 15, 15], 95, 95)), undefined)
  assert.equal(highIVSource(row('swampert', [0, 15, 15], 99, 90, true)), undefined)
})

test('qualifying entries can be highlighted independently of filtering', () => {
  const high = highIVSource(row('mudkip', [15, 15, 15], 100, 100))
  assert.equal(high, 'both')
  assert.equal(collectionHighlight('overall', true), 'Overall IV >95%')
  assert.equal(collectionHighlight('league', true), 'League IV >95%')
  assert.equal(collectionHighlight(high, true), 'Overall & league IV >95%')
  assert.equal(collectionHighlight(high, false), undefined)
})

test('evolution stages compete for one leader per category and distinct regional lines stay separate', () => {
  const rows = [
    row('swampert', [15, 15, 15], 60, 80),
    row('mudkip', [0, 15, 15], 95, 70),
    row('marshtomp', [5, 15, 15], 70, 99),
    row('swampert', [0, 0, 0], 10, 20),
    row('rattata', [3, 4, 5], 50, 50),
    row('rattata_alolan', [1, 2, 3], 25, 20),
  ]
  const marked = markCollectionLeaders(rows)
  assert.deepEqual(marked.map((item) => item.leaders), [
    flags(true, false, false),
    flags(false, true, false),
    flags(false, false, true),
    flags(false, false, false),
    flags(true, true, true),
    flags(true, true, true),
  ])
  assert.equal(marked[0].entry, rows[0].entry)
  assert.ok(!('leaders' in rows[0]))
  assert.deepEqual(markCollectionLeaders([]), [])
})

test('exact ties favor the newest save and scores are compared before rounding', () => {
  assert.equal(formatPercentile(90.01), formatPercentile(90.02))
  const rows = [
    row('eevee', [10, 15, 15], 90.01, 99),
    row('eevee', [15, 10, 15], 90.02, 98),
    row('sylveon', [10, 14, 15], 90.02, 99),
  ]
  assert.deepEqual(markCollectionLeaders(rows).map((item) => item.leaders), [
    flags(true, false, true), flags(false, true, false), flags(false, false, false),
  ])
})

test('split evolutions compete without a saved ancestor, with medals only for eligible league entries', () => {
  const rows = [
    row('umbreon', [15, 15, 15], 100, 100, true, true),
    row('espeon', [0, 0, 0], 0, 10, false, true),
  ]
  assert.deepEqual(markCollectionLeaders(rows).map((item) => item.leaders), [
    flags(true, false, false), flags(false, true, false),
  ])
})

test('leaders update after collection changes and stay marked when rows are filtered or reordered', () => {
  const winner = row('eevee', [15, 15, 15], 100, 100)
  const other = row('vaporeon', [15, 15, 15], 100, 100)
  const ranked = markCollectionLeaders([winner, other])
  assert.deepEqual(ranked.slice().reverse()[0].leaders, flags(false, false, false))
  assert.deepEqual(ranked.filter((r) => r.entry === other.entry)[0].leaders, flags(false, false, false))
  assert.deepEqual(markCollectionLeaders([other])[0].leaders, flags(true, true, true))
})

test('league leaders follow the displayed best eligible result when evolutions are toggled', () => {
  const entries: Entry[] = [
    { id: 'mudkip', ivs: [0, 15, 15] },
    { id: 'mudkip', ivs: [5, 15, 15] },
    { id: 'swampert', ivs: [3, 15, 15] },
  ]
  const families = entries.map((entry) => ({ entry, family: compareFamily(entry, 50) }))
  const marked = (include: boolean) => markCollectionLeaders(families.map((row) => ({
    ...row, ranks: bestByLeague(row.family, include),
  })))
  assert.deepEqual(marked(false).map((item) => item.leaders), [
    flags(false, false, false), flags(true, false, false), flags(false, true, true),
  ])
  assert.deepEqual(marked(true).map((item) => item.leaders), [
    flags(false, true, true), flags(true, false, false), flags(false, false, false),
  ])
})
