// Snapshot the data needed for offline analysis. No network calls during ranking.
import { mkdir, writeFile } from 'node:fs/promises'

const base = 'https://raw.githubusercontent.com/'
const pvpoke = 'pvpoke/pvpoke/master/'
async function get(path) {
  const res = await fetch(base + path)
  if (!res.ok) throw Error(path + ' returned ' + res.status)
  return res
}
const [pokemon, source, art, license, example] = await Promise.all([
  get(pvpoke + 'src/data/gamemaster/pokemon.json').then((r) => r.json()),
  get(pvpoke + 'src/js/pokemon/Pokemon.js').then((r) => r.text()),
  get('PokeAPI/pokeapi/master/data/v2/csv/pokemon.csv').then((r) => r.text()),
  get(pvpoke + 'LICENSE').then((r) => r.text()),
  get('PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/10115.png').then((r) => r.arrayBuffer()),
])

const [paths, great, ultra] = await Promise.all([
  fetch('https://pogoapi.net/api/v1/pokemon_evolutions.json').then((r) => r.json()),
  ...[1500, 2500].map((cap) =>
    get(pvpoke + 'src/data/rankings/all/overall/rankings-' + cap + '.json').then((r) => r.json()),
  ),
])
if (paths.length < 400 || great.length < 500 || ultra.length < 500)
  throw Error('Incomplete evolution or ranking data')

const cpms = JSON.parse(source.match(/var cpms\s*=\s*(\[[^\]]+\])/)[1]).slice(0, 101)
if (cpms.length !== 101 || cpms.some((c, i) => !Number.isFinite(c) || c <= (cpms[i - 1] || 0))) {
  throw Error('Unexpected CP multipliers')
}
const artwork = new Map(
  art
    .trim()
    .split('\n')
    .slice(1)
    .map((row) => {
      const [id, name] = row.split(',')
      return [name, +id]
    }),
)

const dex = pokemon
  .filter(
    (p) =>
      !p.tags?.includes('shadow') &&
      !p.speciesId.endsWith('_shadow') &&
      p.speciesId !== 'swalotm' &&
      p.dex > 0,
  )
  .map(({ speciesId: id, speciesName, dex, types, baseStats }) => {
    const { atk, def, hp } = baseStats
    const name = speciesName.replace(/^(.+) \((Alolan|Galarian|Hisuian|Paldean)\)$/, '$2 $1')
    const key = id
      .replaceAll('_', '-')
      .replace(/-(alola|galar|hisui|paldea)(?:ian|an|n)\b/, '-$1')
      .replace(/-crowned-(sword|shield)$/, '-crowned')
      .replace(/-rider$/, '')
      .replace(/-dawn-wings$/, '-dawn')
      .replace(/-dusk-mane$/, '-dusk')
      .replace(/^tauros-(.+)$/, 'tauros-paldea-$1-breed')
    const image = artwork.get(key) ?? dex
    const overall = [great, ultra].map((list) => list.findIndex((p) => p.speciesId === id) + 1)
    return { id, dex, name, types: types.filter((t) => t !== 'none'), stats: [atk, def, hp], image, overall }
  })
if (dex.length < 900 || dex.some((s) => s.stats.some((x) => !x || x < 0)))
  throw Error('Unexpected species stats')

// GO's evolution table accounts for split lines, forms and game-specific restrictions.
function resolveForm({ pokemon_id, form }) {
  const forms = dex.filter((p) => p.dex === pokemon_id && !p.id.includes('_mega'))
  const key = form
    .toLowerCase()
    .replace(/^alola$/, 'alolan')
    .replace(/^paldea$/, 'paldean')
  if (forms.length === 1) return forms[0]
  const found =
    forms.find((p) => p.id === forms[0].id.split('_')[0] + '_' + key) ??
    forms.find((p) => p.id.endsWith('_' + key))
  if (found) return found
  if (key === 'normal') return forms.find((p) => !p.id.includes('_')) ?? forms[0]
  console.warn(
    'Unmatched form',
    pokemon_id,
    form,
    forms.map((p) => p.id),
  )
}
const evolutions = {}
for (const path of paths) {
  if (path.form === '2020') continue // Costume-specific Slowpoke isn't a separate entry.
  const parent = resolveForm(path)
  if (!parent) continue
  for (const next of path.evolutions) {
    const child = resolveForm(next)
    if (!child || child.id === parent.id) continue
    const branches = (evolutions[parent.id] ??= [])
    const existing = branches.find((edge) => edge.id === child.id)
    if (!existing) branches.push({ id: child.id, gender: next.gender_required })
    else if (existing.gender !== next.gender_required) delete existing.gender
  }
}
// Coin evolutions are omitted from the candy evolution table.
evolutions.gimmighoul = [{ id: 'gholdengo' }]
const snapshot = {
  date: new Date().toISOString().slice(0, 10),
  counts: [great.length, ultra.length],
  evolutions,
}
await mkdir('src/data', { recursive: true })
await mkdir('public', { recursive: true })
await Promise.all([
  writeFile('src/data/species.json', '[\n' + dex.map((p) => JSON.stringify(p)).join(',\n') + '\n]\n'),
  writeFile('src/data/multipliers.json', JSON.stringify(cpms) + '\n'),
  writeFile('src/data/leagues.json', JSON.stringify(snapshot, null, 2) + '\n'),
  writeFile('public/PvPoke-LICENSE.txt', license),
  writeFile('public/marowak.png', new Uint8Array(example)),
])
console.log('Saved', dex.length, 'forms and', cpms.length, 'CP multipliers.')
