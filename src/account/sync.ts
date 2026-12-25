import type { Match, Player } from '../core/types'
import { parseMatch, parsePlayer, SCHEMA_VERSION } from '../storage/schema'

/** État de synchronisation d'une fiche ; `at` départage deux téléphones. */
export interface SyncRecord {
  key: string
  at: number
  dirty: boolean
}
export interface Change {
  key: string
  at: number
  body: unknown
}
export interface SyncReply {
  reset: boolean
  rev: number
  more: boolean
  changes: Change[]
  /** Parties du compte partagées en ce moment ; absent d'un serveur plus ancien. */
  shares?: { matchId: string; token: string }[]
}
export interface Docs {
  matches: Match[]
  players: Player[]
}

export const matchKey = (id: string) => `match:${id}`
export const playerKey = (id: string) => `player:${id}`

/** Toujours après la dernière version connue, même si l'horloge du téléphone retarde. */
export const stamp = (key: string, known: Map<string, SyncRecord>, now: number): SyncRecord => ({
  key, at: Math.max(now, (known.get(key)?.at ?? 0) + 1), dirty: true,
})

const MAX_BATCH_CHARS = 2_000_000
const MAX_BATCH = 100

export function nextBatch(records: Iterable<SyncRecord>, docs: Docs): Change[] {
  const batch: Change[] = []
  let size = 0
  for (const r of records) {
    if (!r.dirty) continue
    const [kind, id] = r.key.split(':')
    const doc = (kind === 'match' ? docs.matches : docs.players).find(d => d.id === id)
    // Fiche absente = supprimée ici : l'envoyer vide la supprime partout.
    const change = { key: r.key, at: r.at, body: doc ? { v: SCHEMA_VERSION, doc } : null }
    size += JSON.stringify(change).length
    if (batch.length && (batch.length >= MAX_BATCH || size > MAX_BATCH_CHARS)) break
    batch.push(change)
  }
  return batch
}

export interface Merge {
  matches: Match[]
  players: Player[]
  removed: string[]
  records: SyncRecord[]
}

/** Trie la réponse du serveur : ce qui a changé ici entre-temps, ou ce qui est illisible, est laissé de côté. */
export function merge(changes: Change[], known: Map<string, SyncRecord>): Merge {
  const out: Merge = { matches: [], players: [], removed: [], records: [] }
  for (const c of changes) {
    const mine = known.get(c.key)
    if (mine?.dirty && mine.at > c.at) continue
    try {
      if (c.body === null) out.removed.push(c.key)
      else if (c.key.startsWith('match:')) out.matches.push(parseMatch(c.body, c.key.slice(6)))
      else out.players.push(parsePlayer(c.body, c.key.slice(7)))
      out.records.push({ key: c.key, at: c.at, dirty: false })
    } catch (e) {
      console.warn('fiche ignorée', c.key, e)
    }
  }
  return out
}
