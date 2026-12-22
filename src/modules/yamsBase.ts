import { cellKey, rankHighest, splitKey } from '../core/engine'
import type { ColumnDef, EntryKey, GameModule, Match, RowDef, RowInput, SeatTotals, SheetDef, Validation } from '../core/types'

export const BONUS_THRESHOLD = 63
export const BONUS_POINTS = 35

const upper = (n: number): RowDef => ({
  id: `n${n}`, labelKey: `n${n}`, shortKey: `n${n}`, section: 'upper', face: n,
  input: { kind: 'choice', values: [1, 2, 3, 4, 5].map(k => k * n) },
})
const lower = (id: string, input: RowInput): RowDef => ({ id, labelKey: id, shortKey: `${id}.short`, section: 'lower', input })
const fixed = (value: number): RowInput => ({ kind: 'fixed', value })
const dice: RowInput = { kind: 'range', min: 5, max: 30 }

export const CLASSIC_ROWS: RowDef[] = [
  ...[1, 2, 3, 4, 5, 6].map(upper),
  lower('three', dice),
  lower('four', dice),
  lower('full', fixed(25)),
  lower('small', fixed(30)),
  lower('large', fixed(40)),
  lower('yams', fixed(50)),
  lower('chance', dice),
]

export const rowMessages = {
  fr: {
    n1: 'As', n2: 'Deux', n3: 'Trois', n4: 'Quatre', n5: 'Cinq', n6: 'Six',
    three: 'Brelan', 'three.short': 'Brelan', four: 'Carré', 'four.short': 'Carré', full: 'Full', 'full.short': 'Full',
    small: 'Petite suite', 'small.short': 'P. suite', large: 'Grande suite', 'large.short': 'G. suite',
    yams: 'Yams', 'yams.short': 'Yams', chance: 'Chance', 'chance.short': 'Chance',
    upper: 'Haut', bonus: 'Bonus', lower: 'Bas',
  },
  en: {
    n1: 'Ones', n2: 'Twos', n3: 'Threes', n4: 'Fours', n5: 'Fives', n6: 'Sixes',
    three: 'Three of a kind', 'three.short': '3 kind', four: 'Four of a kind', 'four.short': '4 kind', full: 'Full house', 'full.short': 'Full',
    small: 'Small straight', 'small.short': 'S. str.', large: 'Large straight', 'large.short': 'L. str.',
    yams: 'Yams', 'yams.short': 'Yams', chance: 'Chance', 'chance.short': 'Chance',
    upper: 'Upper', bonus: 'Bonus', lower: 'Lower',
  },
}

export function acceptsValue(input: RowInput, value: number): boolean {
  if (!Number.isInteger(value)) return false
  if (input.kind === 'fixed') return value === input.value
  if (input.kind === 'choice') return input.values.includes(value)
  return value >= input.min && value <= input.max
}

/** Une ligne vide ou barrée n'impose rien à l'autre. */
function respectsPair(match: Match, seatId: string, columnId: string, row: RowDef, value: number): boolean {
  const other = row.versus && match.entries[cellKey(seatId, columnId, row.versus.rowId)]
  if (!other || other.struck) return true
  return row.versus!.must === 'above' ? value > other.value : value < other.value
}

const OK: Validation = { ok: true }
const no = (reason: Exclude<Validation, { ok: true }>['reason']): Validation => ({ ok: false, reason })

type Identity = Pick<GameModule, 'id' | 'rulesVersion' | 'players' | 'messages' | 'emblem'>

/** Les variantes de Yams ne diffèrent que par leur feuille (colonnes et lignes). */
export function yamsModule(identity: Identity, sheetFor: (rulesVersion: number) => { columns: ColumnDef[]; rows: RowDef[] }): GameModule {
  const sheet = (_config: unknown, rulesVersion: number): SheetDef => sheetFor(rulesVersion)

  function locate(match: Match, key: EntryKey) {
    const { columns, rows } = sheetFor(match.rulesVersion)
    const { seatId, columnId, rowId } = splitKey(key)
    const column = columns.find(c => c.id === columnId)
    const row = rows.find(r => r.id === rowId)
    if (!column || !row || !match.seats.some(s => s.id === seatId)) return null
    // Cases de la colonne, dans l'ordre où elles doivent être remplies.
    const sequence = (column.order === 'up' ? [...rows].reverse() : rows).map(r => cellKey(seatId, columnId, r.id))
    return { seatId, column, row, sequence }
  }

  function cellStatus(match: Match, key: EntryKey) {
    if (match.entries[key]) return 'filled' as const
    const at = locate(match, key)
    if (!at) return 'locked' as const
    if (at.column.order === 'free') return 'open' as const
    return at.sequence.find(k => !match.entries[k]) === key ? ('open' as const) : ('locked' as const)
  }

  function totals(match: Match): Record<string, SeatTotals> {
    const { columns, rows } = sheetFor(match.rulesVersion)
    return Object.fromEntries(match.seats.map(seat => {
      const cols: SeatTotals['columns'] = {}
      let grandTotal = 0
      for (const c of columns) {
        const sum = (section: string) => rows
          .filter(r => r.section === section)
          .reduce((acc, r) => acc + (match.entries[cellKey(seat.id, c.id, r.id)]?.value ?? 0), 0)
        const up = sum('upper')
        const low = sum('lower')
        const bonus = up >= BONUS_THRESHOLD ? BONUS_POINTS : 0
        const total = (up + bonus + low) * c.multiplier
        cols[c.id] = {
          lines: [
            { id: 'upper', labelKey: 'upper', after: 'upper', value: up },
            { id: 'bonus', labelKey: 'bonus', after: 'upper', value: bonus },
            { id: 'lower', labelKey: 'lower', after: 'lower', value: low },
          ],
          total,
        }
        grandTotal += total
      }
      return [seat.id, { columns: cols, grandTotal }]
    }))
  }

  return {
    ...identity,
    scoring: 'grid',
    features: { leaderboard: false, titleOnFinish: 'optional' },
    defaultConfig: {},
    parseConfig: parseEmptyConfig,
    sheet,
    cellStatus,
    validate(match, action) {
      const at = locate(match, action.key)
      if (!at) return no('unknownCell')
      if (action.type === 'clear') {
        if (!match.entries[action.key]) return no('nothingToClear')
        // Effacer ailleurs qu'en bout de colonne forcée créerait un trou dans l'ordre.
        const last = at.sequence.filter(k => match.entries[k]).at(-1)
        return at.column.order === 'free' || last === action.key ? OK : no('clearOrder')
      }
      if (cellStatus(match, action.key) === 'locked') return no('forcedOrder')
      if (action.type === 'strike') return OK
      if (!acceptsValue(at.row.input, action.value)) return no('badValue')
      if (!respectsPair(match, at.seatId, at.column.id, at.row, action.value)) return no('pairOrder')
      if (at.column.requiresDry && !action.dry) return no('needsDry')
      return !at.column.requiresDry && action.dry ? no('badValue') : OK
    },
    verify(match) {
      for (const [key, entry] of Object.entries(match.entries)) {
        const at = locate(match, key)
        if (!at) return no('unknownCell')
        if (entry.struck ? entry.value !== 0 || entry.dry : !acceptsValue(at.row.input, entry.value)) return no('badValue')
        if (!entry.struck && !respectsPair(match, at.seatId, at.column.id, at.row, entry.value)) return no('pairOrder')
        if (!entry.struck && at.column.requiresDry !== Boolean(entry.dry)) return no('needsDry')
        if (at.column.order !== 'free' && at.sequence.slice(0, at.sequence.indexOf(key)).some(k => !match.entries[k])) return no('forcedOrder')
      }
      return OK
    },
    totals,
    result: match => rankHighest(match, totals(match)),
  }
}

export function parseEmptyConfig(raw: unknown) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || Object.keys(raw).length) throw new Error('badConfig')
  return {}
}
