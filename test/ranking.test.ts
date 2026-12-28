import assert from 'node:assert/strict'
import test from 'node:test'
import {
  atLevel,
  byId,
  currentLevel,
  findSpecies,
  formatPercentile,
  rankIVs,
  type Entry,
  type IVs,
} from '../src/rank'
import { bestByLeague, branches, compareFamily, evolutionPaths } from '../src/evolutions'

test('appraisal matches CP, HP and competition ranks at level 50', () => {
  const entry: Entry = { id: 'marowak_alolan', cp: 776, ivs: [13, 15, 15] }
  const marowak = byId.get(entry.id)!
  assert.equal(currentLevel(marowak, entry), 15)
  assert.equal(atLevel(marowak.stats, entry.ivs, 15).hp, 87)
  const gl = rankIVs(entry, 1500, 50)
  assert.deepEqual([gl.rank, gl.level, gl.cp, gl.best.ivs], [2957, 28.5, 1476, [0, 14, 14]])
  const ul = rankIVs(entry, 2500, 50)
  assert.deepEqual([ul.rank, ul.tied, ul.level, ul.cp], [13, 2, 50, 2049])
  assert.deepEqual(ul.best.ivs, [15, 15, 15])
  assert.equal(ul.rank, rankIVs({ ...entry, ivs: [13, 15, 14] }, 2500, 50).rank)
})

test('binary level lookup agrees with independent exhaustive half-level search', () => {
  const base = byId.get('azumarill')!.stats
  for (const max of [40, 50, 51] as const) {
    const ivs: IVs = [0, 15, 15]
    const own = rankIVs({ id: 'azumarill', ivs }, 1500, max)
    let better = 0,
      best = 0
    for (let a = 0; a < 16; a++)
      for (let d = 0; d < 16; d++)
        for (let s = 0; s < 16; s++) {
          let level = max
          while (level > 1 && atLevel(base, [a, d, s], level).cp > 1500) level -= 0.5
          const { product } = atLevel(base, [a, d, s], level)
          if (product > own.product) better++
          best = Math.max(best, product)
        }
    assert.equal(own.rank, better + 1)
    assert.equal(own.best.product, best)
    assert.ok(own.level <= max && own.cp <= 1500)
  }
})

test('inclusive cap, level limits and above-cap warnings', () => {
  const umbreon: Entry = { id: 'umbreon', ivs: [0, 15, 15], cp: 1528 }
  const gl = rankIVs(umbreon, 1500, 50)
  assert.deepEqual([gl.cp, gl.rank, gl.overCap, gl.percentile], [1500, 1, true, 100])
  assert.equal(rankIVs(umbreon, 2500, 40).level, 40)
  assert.equal(rankIVs(umbreon, 2500, 51).level, 51)
  assert.equal(formatPercentile(100), '100%')
  assert.equal(formatPercentile(99.975), '>99.9%')
  assert.equal(formatPercentile(99.7), '99.7%')
  assert.equal(formatPercentile(0), '0%')
  assert.equal(findSpecies('Marowak Alolan')[0]?.id, 'marowak_alolan')
  assert.equal(findSpecies('#0105')[0].dex, 105)
})

const base: IVs = [0, 15, 15]
const forms = (id: string, ivs: IVs = base) => evolutionPaths({ id, ivs }).map((s) => s.id)
test('checks every descendant, including split branches and conditional evolutions', () => {
  assert.equal(forms('eevee').length, 9)
  assert.deepEqual(forms('mudkip'), ['mudkip', 'marshtomp', 'swampert'])
  assert.deepEqual(forms('marshtomp'), ['marshtomp', 'swampert'])
  assert.deepEqual(forms('marowak_alolan'), ['marowak_alolan'])
  assert.deepEqual(forms('ralts').sort(), ['gallade', 'gardevoir', 'kirlia', 'ralts'])
  assert.deepEqual(forms('tyrogue', [12, 13, 13]), ['tyrogue', 'hitmonchan', 'hitmontop'])
  assert.deepEqual(forms('tyrogue', [14, 13, 13]), ['tyrogue', 'hitmonlee'])
  assert.equal(evolutionPaths({ id: 'ralts', ivs: base }).find((p) => p.id === 'gallade')?.gender, 'Male')
})

test('regional forms stay on their own paths', () => {
  for (const [root, next] of [
    ['rattata', 'raticate'],
    ['rattata_alolan', 'raticate_alolan'],
    ['wooper', 'quagsire'],
    ['wooper_paldean', 'clodsire'],
    ['darumaka', 'darmanitan_standard'],
    ['darumaka_galarian', 'darmanitan_galarian_standard'],
    ['meowth_galarian', 'perrserker'],
  ]) {
    assert.deepEqual(forms(root), [root, next])
  }
})

test('all evolution links resolve, have no duplicates and cannot loop', () => {
  for (const [id, paths] of Object.entries(branches)) {
    assert.ok(byId.has(id))
    assert.equal(new Set(paths.map((p) => p.id)).size, paths.length)
    for (const path of paths) {
      assert.ok(byId.has(path.id), path.id)
      assert.ok(!forms(path.id).includes(id))
    }
  }
})

test('actual projected CP, per-league eligibility and collection ranking', () => {
  const family = compareFamily({ id: 'mudkip', ivs: base, cp: 720 }, 50)
  assert.deepEqual(family.levels, [25])
  assert.deepEqual(
    family.rows.map((p) => p.form.cp),
    [720, 1157, 1981],
  )
  const final = family.rows[2]
  assert.deepEqual(final.form.ivs, base)
  assert.deepEqual(
    final.results.map((r) => r.overCap),
    [true, false],
  )
  assert.deepEqual(
    bestByLeague(family, false).map((s) => s.pokemon.id),
    ['mudkip', 'mudkip'],
  )
  assert.deepEqual(
    bestByLeague(family, true).map((s) => [s.pokemon.id, s.result.rank]),
    [
      ['marshtomp', 18],
      ['swampert', 4],
    ],
  )
  const eevee = compareFamily({ id: 'eevee', ivs: base, cp: 748 }, 50)
  assert.equal(bestByLeague(eevee, true)[0].pokemon.id, 'eevee')
  assert.equal(bestByLeague(eevee, true)[1].pokemon.id, 'jolteon')
})

test('a missing or implausible CP does not invent an evolution level', () => {
  for (const cp of [undefined, 9999]) {
    const result = compareFamily({ id: 'eevee', ivs: base, cp }, 50)
    assert.deepEqual(result.levels, [])
    assert.ok(result.rows.slice(1).every((r) => r.form.cp === undefined))
  }
})
