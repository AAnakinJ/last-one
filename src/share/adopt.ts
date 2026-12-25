import { applyAction } from '../core/engine'
import type { EntryAction, Match, Player } from '../core/types'
import { moduleOf } from '../modules/registry'

/** Un QR code hors ligne ne transmet que les cases : on refait un journal qui respecte les règles du jeu. */
export function rebuildJournal(source: Match, at: number): Match {
  const mod = moduleOf(source)
  let match: Match = { ...source, status: 'active', entries: {}, journal: [], result: null }
  let left = Object.entries(source.entries)
  while (left.length) {
    const later: typeof left = []
    for (const [key, e] of left) {
      const action: EntryAction = e.struck ? { type: 'strike', key } : { type: 'set', key, value: e.value, dry: e.dry }
      const done = applyAction(mod, match, action, at)
      if (done.ok) match = done.match
      else later.push([key, e])
    }
    if (later.length === left.length) throw new Error('incoherent')
    left = later
  }
  return { ...source, entries: match.entries, journal: match.journal }
}

/** Identifiant tiré du contenu : ajouter deux fois le même QR code ne crée pas deux parties. */
export async function snapshotId(m: Match): Promise<string> {
  const content = JSON.stringify([m.gameId, m.rulesVersion, m.title, m.seats.map(s => s.name), Object.entries(m.entries).sort(([a], [b]) => (a < b ? -1 : 1))])
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content)))
  return `qr-${[...hash.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('')}`
}

/** Installe à la table les joueurs déjà connus ici (même nom, à la casse près) ; les autres sont créés. */
export function seatPlayers(names: string[], known: Player[], now: number, newId: () => string): { seated: Player[]; created: Player[] } {
  const created: Player[] = [], seated: Player[] = []
  for (const name of names) {
    const old = known.find(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase() && !seated.includes(p))
    if (old) { seated.push(old); continue }
    const p = { id: newId(), name, createdAt: now, archived: false }
    created.push(p)
    seated.push(p)
  }
  return { seated, created }
}
