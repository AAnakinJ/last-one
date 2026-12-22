import type { Change, Entry, EntryAction, EntryKey, GameModule, Match, MatchResult, Player, Reason } from './types'

export const cellKey = (seatId: string, columnId: string, rowId: string): EntryKey => `${seatId}:${columnId}:${rowId}`

export function splitKey(key: EntryKey) {
  const [seatId = '', columnId = '', rowId = '', ...rest] = key.split(':')
  return rest.length ? { seatId: '', columnId: '', rowId: '' } : { seatId, columnId, rowId }
}

export function createMatch(mod: GameModule, players: Player[], id: string, now: number): Match {
  if (players.length < mod.players.min || players.length > mod.players.max) throw new Error('playerCount')
  if (new Set(players.map(p => p.id)).size !== players.length) throw new Error('duplicatePlayer')
  return {
    id,
    gameId: mod.id,
    rulesVersion: mod.rulesVersion,
    config: mod.defaultConfig,
    status: 'active',
    title: null,
    seats: players.map((p, i) => ({ id: `s${i}`, playerId: p.id, name: p.name })),
    entries: {},
    journal: [],
    result: null,
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
  }
}

function write(entries: Match['entries'], key: EntryKey, entry: Entry | null) {
  const next = { ...entries }
  if (entry) next[key] = entry
  else delete next[key]
  return next
}

/** Une partie terminée reste corrigeable : son résultat suit alors ses cases. */
function touch(mod: GameModule, match: Match, now: number): Match {
  const next = { ...match, updatedAt: now }
  return next.status === 'finished' ? { ...next, result: mod.result(next) } : next
}

export type Applied = { ok: true; match: Match } | { ok: false; reason: Reason }

export function applyAction(mod: GameModule, match: Match, action: EntryAction, now: number): Applied {
  const check = mod.validate(match, action)
  if (!check.ok) return check
  const before = match.entries[action.key] ?? null
  let after: Entry | null = null
  if (action.type === 'strike') after = { value: 0, struck: true }
  if (action.type === 'set') after = action.dry ? { value: action.value, dry: true } : { value: action.value }
  if (before?.value === after?.value && before?.struck === after?.struck && before?.dry === after?.dry) return { ok: true, match }
  const change: Change = { key: action.key, before, after, at: now }
  return {
    ok: true,
    match: touch(mod, { ...match, entries: write(match.entries, action.key, after), journal: [...match.journal, change] }, now),
  }
}

export function undo(mod: GameModule, match: Match, now: number): Match {
  const last = match.journal.at(-1)
  if (!last) return match
  return touch(mod, { ...match, entries: write(match.entries, last.key, last.before), journal: match.journal.slice(0, -1) }, now)
}

export function finishMatch(mod: GameModule, match: Match, title: string, now: number): Match {
  const clean = title.trim() || null
  if (!clean && mod.features.titleOnFinish === 'required') throw new Error('titleRequired')
  return { ...match, status: 'finished', title: clean, result: mod.result(match), updatedAt: now, finishedAt: match.finishedAt ?? now }
}

/** Classement « 1, 1, 3 » ; tous les premiers ex æquo gagnent. */
export function rankHighest(match: Match, totals: Record<string, { grandTotal: number }>): MatchResult {
  const all = match.seats.map(s => ({ seatId: s.id, total: totals[s.id]?.grandTotal ?? 0 }))
  const scores = all
    .map(s => ({ ...s, rank: 1 + all.filter(o => o.total > s.total).length }))
    .sort((a, b) => a.rank - b.rank)
  const played = Object.keys(match.entries).length > 0
  return { scores, winnerSeatIds: played ? scores.filter(s => s.rank === 1).map(s => s.seatId) : [] }
}
