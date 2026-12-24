import * as v from 'valibot'
import { applyAction } from '../core/engine'
import type { Entry, EntryAction, Match, Player, Settings } from '../core/types'
import { getModule } from '../modules/registry'

/** Version commune au QR et au JSON. À incrémenter avec une migration à chaque changement de format. */
export const SCHEMA_VERSION = 1

export type ImportErrorCode = 'malformed' | 'tooNew' | 'unknownGame' | 'incoherent'
export class ImportError extends Error {
  constructor(readonly code: ImportErrorCode, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
  }
}

export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>
/** migrations[n] transforme un document de version n en version n+1. */
export const BACKUP_MIGRATIONS: Record<number, Migration> = {}
export const QR_MIGRATIONS: Record<number, Migration> = {}

export function migrate(raw: unknown, migrations: Record<number, Migration>, current = SCHEMA_VERSION): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ImportError('malformed')
  let doc = raw as Record<string, unknown>
  let version = doc.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new ImportError('malformed', 'schemaVersion')
  if (version > current) throw new ImportError('tooNew')
  while (version < current) {
    const step: Migration | undefined = migrations[version]
    if (!step) throw new ImportError('malformed', `no migration from ${version}`)
    version++
    doc = { ...step(doc), schemaVersion: version }
  }
  return doc
}

export function parseStrict<T>(schema: v.GenericSchema<unknown, T>, raw: unknown): T {
  const res = v.safeParse(schema, raw)
  if (!res.success) throw new ImportError('malformed', v.getDotPath(res.issues[0]) ?? '')
  return res.output
}

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(64))
const time = v.pipe(v.number(), v.integer(), v.minValue(0))
export const nameSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(24))
export const titleSchema = v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(60)))
const entry = v.strictObject({
  value: v.pipe(v.number(), v.integer()),
  struck: v.optional(v.literal(true)),
  dry: v.optional(v.literal(true)),
})
const player = v.strictObject({ id, name: nameSchema, createdAt: time, archived: v.boolean() })
const match = v.strictObject({
  id,
  gameId: id,
  rulesVersion: v.pipe(v.number(), v.integer(), v.minValue(1)),
  config: v.unknown(),
  status: v.picklist(['active', 'finished']),
  title: titleSchema,
  seats: v.array(v.strictObject({ id, playerId: id, name: nameSchema })),
  entries: v.record(v.string(), entry),
  journal: v.array(v.strictObject({ key: v.string(), before: v.nullable(entry), after: v.nullable(entry), at: time })),
  result: v.nullable(v.strictObject({
    scores: v.array(v.strictObject({ seatId: id, total: v.pipe(v.number(), v.integer()), rank: v.pipe(v.number(), v.integer()) })),
    winnerSeatIds: v.array(id),
  })),
  createdAt: time,
  updatedAt: time,
  finishedAt: v.nullable(time),
})
export const backupSchema = v.strictObject({
  format: v.literal('dice-score-backup'),
  schemaVersion: v.literal(SCHEMA_VERSION),
  appVersion: v.string(),
  exportedAt: time,
  data: v.strictObject({
    players: v.array(player),
    matches: v.array(match),
    settings: v.strictObject({ locale: v.picklist(['fr', 'en']) }),
  }),
})
export interface BackupData {
  players: Player[]
  matches: Match[]
  settings: Settings
}

const same = (a: Entry | null, b: Entry | null) => a?.value === b?.value && a?.struck === b?.struck && a?.dry === b?.dry

/**
 * Cohérence d'une partie importée : rejouer son journal depuis une feuille vide doit
 * passer toutes les règles du module et redonner exactement les mêmes cases.
 */
export function checkMatch(raw: Match): Match {
  const mod = getModule(raw.gameId)
  if (!mod) throw new ImportError('unknownGame', raw.gameId)
  if (raw.rulesVersion > mod.rulesVersion) throw new ImportError('tooNew')
  let config: unknown
  try {
    config = mod.parseConfig(raw.config)
  } catch {
    throw new ImportError('malformed', 'config')
  }
  const n = raw.seats.length
  if (n < mod.players.min || n > mod.players.max || new Set(raw.seats.map(s => s.id)).size !== n || new Set(raw.seats.map(s => s.playerId)).size !== n)
    throw new ImportError('incoherent', 'seats')
  if ((raw.status === 'finished') !== (raw.finishedAt !== null)) throw new ImportError('incoherent', 'status')
  if (raw.status === 'finished' && !raw.title && mod.features.titleOnFinish === 'required') throw new ImportError('incoherent', 'title')

  let replay: Match = { ...raw, config, status: 'active', entries: {}, journal: [], result: null }
  for (const c of raw.journal) {
    if (!same(replay.entries[c.key] ?? null, c.before)) throw new ImportError('incoherent', 'journal')
    const action: EntryAction = !c.after
      ? { type: 'clear', key: c.key }
      : c.after.struck
        ? { type: 'strike', key: c.key }
        : { type: 'set', key: c.key, value: c.after.value, dry: c.after.dry }
    const done = applyAction(mod, replay, action, c.at)
    if (!done.ok) throw new ImportError('incoherent', done.reason)
    replay = done.match
  }
  const keys = Object.keys(raw.entries)
  if (keys.length !== Object.keys(replay.entries).length || keys.some(k => !same(raw.entries[k] ?? null, replay.entries[k] ?? null)))
    throw new ImportError('incoherent', 'entries')
  // Le résultat est recalculé, jamais cru sur parole.
  return { ...raw, config, result: raw.status === 'finished' ? mod.result(raw) : null }
}

/** Fiche synchronisée : { v, doc }, contrôlée aussi strictement qu'un import. */
function parseDoc<T extends { id: string }>(schema: v.GenericSchema<unknown, T>, raw: unknown, wantedId: string): T {
  const { v: version, doc } = parseStrict(v.strictObject({ v: v.number(), doc: v.unknown() }), raw)
  if (version > SCHEMA_VERSION) throw new ImportError('tooNew')
  // À la version 2 du format, les fiches d'une version antérieure devront être migrées ici.
  const out = parseStrict(schema, doc)
  if (out.id !== wantedId) throw new ImportError('incoherent', 'id')
  return out
}
export const parseMatch = (raw: unknown, id: string): Match => {
  const m = parseDoc(match, raw, id)
  return checkMatch({ ...m, config: m.config ?? null })
}
export const parsePlayer = (raw: unknown, id: string): Player => parseDoc(player, raw, id)
