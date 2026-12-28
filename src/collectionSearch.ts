import { evolutionFamilyId } from './evolutions'
import { normalize, species } from './rank'

export function createCollectionSearch(query: string, includeEvolutions: boolean): (id: string) => boolean {
  const nameQuery = normalize(query)
  if (!nameQuery) return () => true

  const dexQuery = query.replace('#', '')
  const groupId = includeEvolutions ? evolutionFamilyId : (id: string) => id
  const matches = new Set<string>()
  for (const { id, name, dex } of species) {
    if (normalize(name).includes(nameQuery) || String(dex).padStart(4, '0').includes(dexQuery)) {
      matches.add(groupId(id))
    }
  }
  return (id: string) => matches.has(groupId(id))
}
