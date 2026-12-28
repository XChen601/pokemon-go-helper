import assert from 'node:assert/strict'
import test from 'node:test'
import { createCollectionSearch } from '../src/collectionSearch'

test('searches the entire saved evolution line by any stage name or Pokédex number', () => {
  const family = ['swampert', 'mudkip', 'marshtomp']
  const saved = [...family, 'ditto', 'mudkip']

  for (const query of ['Mudkip', 'Marshtomp', 'Swampert', '#0259']) {
    assert.deepEqual(saved.filter(createCollectionSearch(query, true)), [...family, 'mudkip'])
  }
  assert.deepEqual(saved.filter(createCollectionSearch('Mudkip', false)), ['mudkip', 'mudkip'])
  assert.deepEqual(saved.filter(createCollectionSearch('#0259', false)), ['marshtomp'])
})

test('a matching split evolution finds saved siblings even when the matching stage is unsaved', () => {
  const saved = ['umbreon', 'espeon', 'ditto']
  assert.deepEqual(saved.filter(createCollectionSearch('VaPoR', true)), ['umbreon', 'espeon'])
  assert.deepEqual(saved.filter(createCollectionSearch('VaPoR', false)), [])
})

test('search expands only the matching regional line and an empty search shows all saved entries', () => {
  const saved = ['wooper', 'quagsire', 'wooper_paldean', 'clodsire']
  assert.deepEqual(saved.filter(createCollectionSearch('Clodsire', true)), ['wooper_paldean', 'clodsire'])
  for (const includeEvolutions of [false, true]) {
    assert.deepEqual(saved.filter(createCollectionSearch('', includeEvolutions)), saved)
  }
})
