import { cellKey, rankHighest, splitKey } from '../core/engine'
import type { GameModule, Match, SeatTotals, Validation } from '../core/types'
import { parseEmptyConfig } from './yamsBase'

const MAX_POINTS = 9999
const MAX_ROUNDS = 999
const COLUMN = 'main'
const OK: Validation = { ok: true }

const roundOf = (match: Match, key: string) => {
  const { seatId, columnId, rowId } = splitKey(key)
  const n = /^r([1-9]\d{0,2})$/.exec(rowId)?.[1]
  return n && columnId === COLUMN && match.seats.some(s => s.id === seatId) ? Number(n) : null
}
const lastRound = (match: Match) => Math.max(0, ...Object.keys(match.entries).map(k => roundOf(match, k) ?? 0))
const goodValue = (v: number) => Number.isInteger(v) && Math.abs(v) <= MAX_POINTS

function totals(match: Match): Record<string, SeatTotals> {
  const last = lastRound(match)
  return Object.fromEntries(match.seats.map(seat => {
    let total = 0
    for (let r = 1; r <= last; r++) total += match.entries[cellKey(seat.id, COLUMN, `r${r}`)]?.value ?? 0
    return [seat.id, { columns: { [COLUMN]: { lines: [], total } }, grandTotal: total }]
  }))
}

function cellStatus(match: Match, key: string) {
  if (match.entries[key]) return 'filled' as const
  const round = roundOf(match, key)
  return round && round <= Math.min(MAX_ROUNDS, lastRound(match) + 1) ? ('open' as const) : ('locked' as const)
}

export const g421: GameModule = {
  id: '421',
  rulesVersion: 1,
  scoring: 'counter',
  players: { min: 2, max: 10 },
  features: { leaderboard: true, titleOnFinish: 'required' },
  emblem: [4, 2, 1],
  defaultConfig: {},
  parseConfig: parseEmptyConfig,
  sheet: () => ({
    columns: [{ id: COLUMN, labelKey: 'main', shortKey: 'main', order: 'free', multiplier: 1, requiresDry: false }],
    rows: 'open',
  }),
  cellStatus,
  validate(match, action) {
    if (cellStatus(match, action.key) === 'locked') return { ok: false, reason: 'unknownCell' }
    if (action.type === 'strike') return { ok: false, reason: 'noStrike' }
    if (action.type === 'clear') return match.entries[action.key] ? OK : { ok: false, reason: 'nothingToClear' }
    return goodValue(action.value) && !action.dry ? OK : { ok: false, reason: 'badValue' }
  },
  verify(match) {
    for (const [key, e] of Object.entries(match.entries)) {
      if (!roundOf(match, key)) return { ok: false, reason: 'unknownCell' }
      if (!goodValue(e.value) || e.struck || e.dry) return { ok: false, reason: 'badValue' }
    }
    return OK
  },
  totals,
  result: match => rankHighest(match, totals(match)),
  messages: {
    fr: { name: '421', tagline: 'Compteur de points et palmarès', main: 'Points' },
    en: { name: '421', tagline: 'Point counter and hall of fame', main: 'Points' },
  },
}
