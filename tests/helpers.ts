import { applyAction, cellKey, createMatch } from '../src/core/engine'
import type { EntryAction, GameModule, Match, Player } from '../src/core/types'

export const people = (...names: string[]): Player[] => names.map(name => ({ id: `p-${name}`, name, createdAt: 1, archived: false }))
export const start = (mod: GameModule, ...names: string[]) => createMatch(mod, people(...names), 'm1', 1)
export const k = (col: string, row: string, seat = 's0') => cellKey(seat, col, row)

export function attempt(mod: GameModule, m: Match, action: EntryAction) {
  return applyAction(mod, m, action, 2)
}
export function play(mod: GameModule, m: Match, ...actions: EntryAction[]): Match {
  return actions.reduce((acc, a) => {
    const r = attempt(mod, acc, a)
    if (!r.ok) throw new Error(`${a.type} ${a.key}: ${r.reason}`)
    return r.match
  }, m)
}
export const set = (key: string, value: number, dry?: boolean): EntryAction => ({ type: 'set', key, value, dry })
export const strike = (key: string): EntryAction => ({ type: 'strike', key })
export const clear = (key: string): EntryAction => ({ type: 'clear', key })

/** Trois dés de chaque face : 63 pile. */
export const upper63 = (col: string, dry?: boolean, seat = 's0') => [1, 2, 3, 4, 5, 6].map(n => set(k(col, `n${n}`, seat), 3 * n, dry))
