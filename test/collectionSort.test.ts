import assert from 'node:assert/strict'
import test from 'node:test'
import { countSpeciesCopies, defaultSortDirection, sortCollection } from '../src/collectionSort'
import { bestByLeague, bestPvPokeByLeague, compareFamily } from '../src/evolutions'
import { byId, type Entry, type IVs } from '../src/rank'

function row(name: string, great: number, ultra: number, cp?: number, greatOverCap = false, ultraOverCap = false) {
  return {
    entry: { id: name, cp, ivs: [0, 0, 0] as IVs },
    pokemon: { name },
    ranks: [
      { result: { percentile: great, overCap: greatOverCap } },
      { result: { percentile: ultra, overCap: ultraOverCap } },
    ],
    pvpokeRanks: [],
  }
}

// Saved order is newest first, independent of the Pokémon names and league ranks.
const rows = [
  row('Pikachu', 40, 70, 800),
  row('Zubat', 90, 20, 95),
  row('Abra', 65, 95, 1200),
]
const names = (items: typeof rows) => items.map((item) => item.pokemon.name)

test('saved order and name support both sort directions without changing the original rows', () => {
  assert.deepEqual(names(sortCollection(rows, 'recent', 'desc')), ['Pikachu', 'Zubat', 'Abra'])
  assert.deepEqual(names(sortCollection(rows, 'recent', 'asc')), ['Abra', 'Zubat', 'Pikachu'])
  assert.deepEqual(names(sortCollection(rows, 'name', 'asc')), ['Abra', 'Pikachu', 'Zubat'])
  assert.deepEqual(names(sortCollection(rows, 'name', 'desc')), ['Zubat', 'Pikachu', 'Abra'])
  assert.deepEqual(names(rows), ['Pikachu', 'Zubat', 'Abra'])
})

test('Great and Ultra League percentiles sort low-to-high or high-to-low independently', () => {
  assert.deepEqual(names(sortCollection(rows, 'great', 'asc')), ['Pikachu', 'Abra', 'Zubat'])
  assert.deepEqual(names(sortCollection(rows, 'great', 'desc')), ['Zubat', 'Abra', 'Pikachu'])
  assert.deepEqual(names(sortCollection(rows, 'ultra', 'asc')), ['Zubat', 'Pikachu', 'Abra'])
  assert.deepEqual(names(sortCollection(rows, 'ultra', 'desc')), ['Abra', 'Pikachu', 'Zubat'])
})

test('PvPoke sorting uses each league’s displayed rank with unranked and over-cap entries last', () => {
  const ranked = (name: string, great?: number, ultra?: number) => ({
    ...row(name, 50, 50),
    pvpokeRanks: [great ? { rank: great } : undefined, ultra ? { rank: ultra } : undefined],
  })
  const unranked = ranked('Ditto')
  const azumarill = ranked('Azumarill', 39, 825)
  const feraligatr = ranked('Feraligatr', undefined, 11)
  const swampert = ranked('Swampert', 72, 49)
  const tied = { ...swampert, entry: { ...swampert.entry, cp: 1000 } }
  const items = [unranked, azumarill, feraligatr, swampert, tied]
  assert.deepEqual(sortCollection(items, 'pvpokeGreat', 'asc'), [azumarill, swampert, tied, unranked, feraligatr])
  assert.deepEqual(sortCollection(items, 'pvpokeGreat', 'desc'), [swampert, tied, azumarill, unranked, feraligatr])
  assert.deepEqual(sortCollection(items, 'pvpokeUltra', 'asc'), [feraligatr, swampert, tied, azumarill, unranked])
  assert.deepEqual(sortCollection(items, 'pvpokeUltra', 'desc'), [azumarill, swampert, tied, feraligatr, unranked])
})

test('PvPoke uses the best eligible form in each league independently of its IV rank', () => {
  const entry: Entry = { id: 'totodile', cp: 845, ivs: [0, 15, 10] }
  const family = compareFamily(entry, 50)
  assert.deepEqual(bestPvPokeByLeague(family, false).map((r) => r?.pokemon.id), ['totodile', undefined])
  assert.deepEqual(bestPvPokeByLeague(family, true).map((r) => r?.pokemon.id), ['croconaw', 'feraligatr'])

  const unknownCP = compareFamily({ ...entry, cp: undefined }, 50)
  assert.equal(bestByLeague(unknownCP, true)[0].pokemon.id, 'croconaw')
  assert.equal(bestPvPokeByLeague(unknownCP, true)[0]?.pokemon.id, 'feraligatr')

  const overCap = compareFamily({ ...entry, id: 'feraligatr', cp: 2200 }, 50)
  assert.equal(bestPvPokeByLeague(overCap, true)[0], undefined)
})

test('CP sorts numerically in either direction with missing CP last', () => {
  const unknown = row('Eevee', 80, 90)
  const alsoUnknown = row('Ditto', 50, 50)
  const tied = row('Squirtle', 50, 50, 800)
  const items = [unknown, ...rows, tied, alsoUnknown]
  assert.deepEqual(names(sortCollection(items, 'cp', 'asc')), ['Zubat', 'Pikachu', 'Squirtle', 'Abra', 'Eevee', 'Ditto'])
  assert.deepEqual(names(sortCollection(items, 'cp', 'desc')), ['Abra', 'Pikachu', 'Squirtle', 'Zubat', 'Eevee', 'Ditto'])
  assert.deepEqual(names(items), ['Eevee', 'Pikachu', 'Zubat', 'Abra', 'Squirtle', 'Ditto'])
})

test('overall IV sorts by total stats regardless of league eligibility and keeps ties in saved order', () => {
  const first = row('Pikachu', 90, 80)
  first.entry.ivs = [0, 15, 15]
  const perfect = row('Dragonite', 10, 20, 3000, true, true)
  perfect.entry.ivs = [15, 15, 15]
  const lowest = row('Abra', 100, 100)
  const tied = row('Zubat', 50, 60)
  tied.entry.ivs = [15, 5, 10]
  const items = [first, perfect, lowest, tied]
  assert.deepEqual(sortCollection(items, 'iv', 'desc'), [perfect, first, tied, lowest])
  assert.deepEqual(sortCollection(items, 'iv', 'asc'), [lowest, first, tied, perfect])
})

test('species copies group entries by count in both directions, with alphabetical group ties', () => {
  const items = [
    row('Eevee', 90, 40, 500),
    row('Pikachu', 50, 60, 300),
    row('Abra', 30, 10, 100),
    row('Eevee', 20, 80, 400),
    row('Abra', 50, 50, 200),
    row('Ditto', 50, 50, 600),
    row('Eevee', 60, 90, 700),
    row('Pikachu', 10, 20, 800),
  ]
  assert.deepEqual(sortCollection(items, 'copies', 'desc'), [items[0], items[3], items[6], items[2], items[4], items[1], items[7], items[5]])
  assert.deepEqual(sortCollection(items, 'copies', 'asc'), [items[5], items[2], items[4], items[1], items[7], items[0], items[3], items[6]])
  assert.deepEqual(names(items), ['Eevee', 'Pikachu', 'Abra', 'Eevee', 'Abra', 'Ditto', 'Eevee', 'Pikachu'])
})

test('species copy counts use saved form IDs and the whole collection, not just the search matches', () => {
  const regular = row('Rattata', 20, 30, 100)
  const alolan = row('Alolan Rattata', 30, 40, 200)
  const second = row('Rattata', 50, 60, 300)
  const evolved = row('Raticate', 50, 60, 500)
  const items = [alolan, regular, second, evolved]
  const counts = countSpeciesCopies(items.map(({ entry }) => entry))
  assert.equal(counts.get('Rattata'), 2)
  assert.equal(counts.get('Alolan Rattata'), 1)
  assert.equal(counts.get('Raticate'), 1)
  assert.deepEqual(sortCollection([alolan, regular], 'copies', 'desc', counts), [regular, alolan])
  assert.deepEqual(sortCollection([alolan, regular], 'copies', 'asc', counts), [alolan, regular])
  const remainingCounts = countSpeciesCopies([alolan.entry, regular.entry, evolved.entry])
  assert.deepEqual(sortCollection([regular, alolan], 'copies', 'desc', remainingCounts), [alolan, regular])
})

function stage(id: string, cp = 100) {
  const item = row(byId.get(id)!.name, 50, 50, cp)
  item.entry.id = id
  return item
}

test('including evolutions counts saved base, intermediate, and final stages together', () => {
  const items = [stage('mudkip'), stage('swampert'), stage('marshtomp'), stage('mudkip', 200), stage('ditto')]
  const entries = items.map(({ entry }) => entry)
  const exact = countSpeciesCopies(entries, false)
  const family = countSpeciesCopies(entries, true)
  assert.deepEqual(items.map(({ entry }) => exact.get(entry.id)), [2, 1, 1, 2, 1])
  assert.deepEqual(items.map(({ entry }) => family.get(entry.id)), [4, 4, 4, 4, 1])
  assert.deepEqual(sortCollection(items, 'copies', 'desc', family, true), [items[2], items[0], items[3], items[1], items[4]])
  assert.deepEqual(sortCollection(items, 'copies', 'asc', family, true), [items[4], items[2], items[0], items[3], items[1]])
  assert.deepEqual(sortCollection(items, 'copies', 'desc', exact, false), [items[0], items[3], items[4], items[2], items[1]])
  // Filtering can hide entries without changing the family total or sort order.
  assert.deepEqual(sortCollection([items[4], items[1]], 'copies', 'desc', family, true), [items[1], items[4]])
  assert.equal(countSpeciesCopies(entries.slice(1), true).get('swampert'), 3)
})

test('equal-count evolution families remain contiguous in either direction', () => {
  const items = [stage('swampert'), stage('metapod'), stage('mudkip'), stage('caterpie'), stage('marshtomp'), stage('butterfree')]
  const expected = [items[5], items[3], items[1], items[4], items[2], items[0]]
  assert.deepEqual(sortCollection(items, 'copies', 'desc', undefined, true), expected)
  assert.deepEqual(sortCollection(items, 'copies', 'asc', undefined, true), expected)
})

test('split branches share a family even without a saved base form, and separate regional lines stay separate', () => {
  const entries = [
    { id: 'umbreon' }, { id: 'espeon' }, { id: 'sylveon' },
    { id: 'rattata' }, { id: 'raticate' }, { id: 'rattata_alolan' },
  ]
  const counts = countSpeciesCopies(entries, true)
  assert.deepEqual(entries.map(({ id }) => counts.get(id)), [3, 3, 3, 2, 2, 1])
  assert.deepEqual(countSpeciesCopies([], true), new Map())
})

test('over-cap entries stay last for the chosen league in both directions', () => {
  const overGreat = row('Mewtwo', 100, 60, undefined, true)
  const overBoth = row('Dragonite', 0, 100, undefined, true, true)
  const items = [overGreat, overBoth, ...rows]
  for (const direction of ['asc', 'desc'] as const) {
    assert.ok(sortCollection(items, 'great', direction).slice(-2).every((item) => item.ranks[0].result.overCap))
    assert.equal(sortCollection(items, 'ultra', direction).at(-1), overBoth)
  }
  assert.deepEqual(names(sortCollection(items, 'ultra', 'asc').slice(0, -1)), ['Zubat', 'Mewtwo', 'Pikachu', 'Abra'])
})

test('equal sort values keep their saved order and empty collections are supported', () => {
  const tied = [row('Pikachu', 50, 60), row('Pikachu', 50, 60)]
  for (const sort of ['name', 'cp', 'iv', 'copies', 'great', 'ultra'] as const) {
    for (const direction of ['asc', 'desc'] as const) {
      assert.equal(sortCollection(tied, sort, direction)[0], tied[0])
      assert.deepEqual(sortCollection([], sort, direction), [])
    }
  }
})

test('each sort criterion keeps its existing default direction', () => {
  assert.equal(defaultSortDirection('recent'), 'desc')
  assert.equal(defaultSortDirection('name'), 'asc')
  assert.equal(defaultSortDirection('cp'), 'desc')
  assert.equal(defaultSortDirection('iv'), 'desc')
  assert.equal(defaultSortDirection('copies'), 'desc')
  assert.equal(defaultSortDirection('great'), 'desc')
  assert.equal(defaultSortDirection('ultra'), 'desc')
  assert.equal(defaultSortDirection('pvpokeGreat'), 'asc')
  assert.equal(defaultSortDirection('pvpokeUltra'), 'asc')
})
