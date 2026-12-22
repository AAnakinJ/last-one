export type Locale = 'fr' | 'en'
/** `${seatId}:${columnId}:${rowId}` */
export type EntryKey = string

export interface Player {
  id: string
  name: string
  createdAt: number
  archived: boolean
}

export interface Seat {
  id: string
  playerId: string
  /** Nom figé au moment de la partie. */
  name: string
}

export interface Entry {
  value: number
  struck?: true
  dry?: true
}

export interface Change {
  key: EntryKey
  before: Entry | null
  after: Entry | null
  at: number
}

export interface MatchResult {
  scores: { seatId: string; total: number; rank: number }[]
  winnerSeatIds: string[]
}

export interface Match {
  id: string
  gameId: string
  rulesVersion: number
  config: unknown
  status: 'active' | 'finished'
  title: string | null
  seats: Seat[]
  entries: Record<EntryKey, Entry>
  journal: Change[]
  result: MatchResult | null
  createdAt: number
  updatedAt: number
  finishedAt: number | null
}

export interface Settings {
  locale: Locale
}

export type RowInput =
  | { kind: 'fixed'; value: number }
  | { kind: 'choice'; values: number[] }
  | { kind: 'range'; min: number; max: number }

export interface ColumnDef {
  id: string
  labelKey: string
  shortKey: string
  order: 'free' | 'down' | 'up'
  multiplier: 1 | 2
  requiresDry: boolean
}

export type Section = 'upper' | 'lower'

export interface RowDef {
  id: string
  labelKey: string
  shortKey: string
  section: Section
  /** Face de dé à dessiner à la place du libellé court. */
  face?: number
  input: RowInput
  /** Doit rester strictement au-dessus ou en dessous d'une autre ligne de la même colonne. */
  versus?: { rowId: string; must: 'above' | 'below' }
  hintKey?: string
}

export interface SheetDef {
  columns: ColumnDef[]
  /** 'open' : manches illimitées, identifiées r1, r2… */
  rows: 'open' | RowDef[]
}

export type EntryAction =
  | { type: 'set'; key: EntryKey; value: number; dry?: boolean }
  | { type: 'strike'; key: EntryKey }
  | { type: 'clear'; key: EntryKey }

export type Reason =
  | 'unknownCell'
  | 'badValue'
  | 'needsDry'
  | 'forcedOrder'
  | 'clearOrder'
  | 'pairOrder'
  | 'noStrike'
  | 'nothingToClear'

export type Validation = { ok: true } | { ok: false; reason: Reason }

export interface TotalLine {
  id: string
  labelKey: string
  /** Section après laquelle la ligne s'affiche. */
  after: Section
  value: number
}

export interface SeatTotals {
  columns: Record<string, { lines: TotalLine[]; total: number }>
  grandTotal: number
}

/** Contrat d'un jeu. Ajouter un jeu = écrire un module et l'inscrire dans modules/registry.ts. */
export interface GameModule<C = unknown> {
  id: string
  rulesVersion: number
  scoring: 'counter' | 'grid'
  players: { min: number; max: number }
  features: { leaderboard: boolean; titleOnFinish: 'required' | 'optional' }
  /** Faces de dés servant d'emblème au jeu. */
  emblem: number[]
  defaultConfig: C
  /** Lève une erreur si la configuration est invalide. */
  parseConfig(raw: unknown): C
  sheet(config: C, rulesVersion: number): SheetDef
  cellStatus(match: Match, key: EntryKey): 'open' | 'locked' | 'filled'
  validate(match: Match, action: EntryAction): Validation
  /** Contrôle l'ensemble d'une partie importée. */
  verify(match: Match): Validation
  totals(match: Match): Record<string, SeatTotals>
  result(match: Match): MatchResult
  messages: Record<Locale, Record<string, string>>
}
