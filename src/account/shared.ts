import type { Match } from '../core/types'
import type { Pending } from './live'

/** Petites données du partage, hors de la base : elles servent aussi à un invité sans compte. */
export interface Joined {
  token: string
  gameId: string
  names: string[]
  at: number
}
interface Saved {
  /** Mes parties partagées : identifiant de partie, jeton. */
  mine: Record<string, string>
  /** Parties des autres, ouvertes ici. */
  joined: Joined[]
  pending: Record<string, Pending[]>
}
const KEY = 'last-one-shared'
const MONTH = 30 * 86_400_000
const EMPTY: Saved = { mine: {}, joined: [], pending: {} }

export function readShared(now = Date.now()): Saved {
  try {
    const s = { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) }
    return { ...s, joined: s.joined.filter(j => j.at > now - MONTH) }
  } catch {
    return EMPTY
  }
}
export function writeShared(patch: Partial<Saved>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readShared(), ...patch }))
  } catch {
    // Stockage plein ou interdit : le direct marche quand même, tant que la page reste ouverte.
  }
}
export function keepPending(token: string, list: Pending[]) {
  const { [token]: _, ...others } = readShared().pending
  writeShared({ pending: list.length ? { ...others, [token]: list } : others })
}
export function rememberJoined(list: Joined[], token: string, match: Match, now: number): Joined[] {
  return [{ token, gameId: match.gameId, names: match.seats.map(s => s.name), at: now }, ...list.filter(j => j.token !== token)].slice(0, 20)
}

const NEXT = 'last-one-next'
/** Après la connexion, on revient à la partie partagée. */
export function returnHere() {
  sessionStorage.setItem(NEXT, location.hash.slice(1))
}
export function takeNext(): string {
  const next = sessionStorage.getItem(NEXT) ?? '/'
  sessionStorage.removeItem(NEXT)
  return next
}
