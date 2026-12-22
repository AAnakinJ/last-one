import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import * as v from 'valibot'
import { cellKey } from '../core/engine'
import type { Entry, GameModule, Match } from '../core/types'
import { getModule } from '../modules/registry'
import { ImportError, migrate, nameSchema, parseStrict, QR_MIGRATIONS, SCHEMA_VERSION, titleSchema } from '../storage/schema'

/** Au-delà, le QR devient trop dense pour être lu d'écran à téléphone. */
export const QR_MAX_CHARS = 1200
const HASH = '#s='

const wireSchema = v.strictObject({
  schemaVersion: v.literal(SCHEMA_VERSION),
  g: v.string(),
  r: v.pipe(v.number(), v.integer(), v.minValue(1)),
  c: v.unknown(),
  t: titleSchema,
  f: v.boolean(),
  d: v.pipe(v.number(), v.integer(), v.minValue(0)),
  n: v.array(nameSchema),
  /** Nombre = valeur, 'x' = barrée, null = vide. Ordre : siège, colonne, ligne. */
  e: v.array(v.nullable(v.union([v.pipe(v.number(), v.integer()), v.literal('x')]))),
})

/** Cases transmises, dans un ordre que l'émetteur et le lecteur déduisent tous deux du module. */
function slots(mod: GameModule, config: unknown, rulesVersion: number, seatIds: string[]) {
  const { columns, rows } = mod.sheet(config, rulesVersion)
  const rowIds = rows === 'open' ? ['r1'] : rows.map(r => r.id)
  return seatIds.flatMap(s => columns.flatMap(c => rowIds.map(r => ({ key: cellKey(s, c.id, r), dry: c.requiresDry }))))
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))

export type Encoded = { ok: true; url: string } | { ok: false; size: number }

/** État courant seulement. Pour un compteur, chaque joueur est réduit à son total. */
export function encodeSnapshot(mod: GameModule, match: Match, baseUrl: string, now: number): Encoded {
  const totals = mod.totals(match)
  const e = mod.scoring === 'counter'
    ? match.seats.map(s => totals[s.id]!.grandTotal)
    : slots(mod, match.config, match.rulesVersion, match.seats.map(s => s.id)).map(({ key }) => {
        const entry = match.entries[key]
        return !entry ? null : entry.struck ? 'x' : entry.value
      })
  const wire = {
    schemaVersion: SCHEMA_VERSION, g: match.gameId, r: match.rulesVersion, c: match.config, t: match.title,
    f: match.status === 'finished', d: now, n: match.seats.map(s => s.name), e,
  }
  const url = baseUrl + HASH + toBase64Url(deflateSync(strToU8(JSON.stringify(wire)), { level: 9 }))
  return url.length <= QR_MAX_CHARS ? { ok: true, url } : { ok: false, size: url.length }
}

/** Reconstruit une partie en lecture seule, jamais enregistrée. */
export function decodeSnapshot(text: string): { match: Match; takenAt: number } {
  const at = text.indexOf(HASH)
  if (at < 0 || text.length > 4000) throw new ImportError('malformed')
  let raw: unknown
  try {
    raw = JSON.parse(strFromU8(inflateSync(fromBase64Url(text.slice(at + HASH.length)))))
  } catch {
    throw new ImportError('malformed')
  }
  const w = parseStrict(wireSchema, migrate(raw, QR_MIGRATIONS))
  const mod = getModule(w.g)
  if (!mod) throw new ImportError('unknownGame', w.g)
  if (w.r > mod.rulesVersion) throw new ImportError('tooNew')
  if (w.n.length < mod.players.min || w.n.length > mod.players.max) throw new ImportError('incoherent', 'players')
  let config: unknown
  try {
    config = mod.parseConfig(w.c)
  } catch {
    throw new ImportError('malformed', 'config')
  }
  const seats = w.n.map((name, i) => ({ id: `s${i}`, playerId: `s${i}`, name }))
  const cells = slots(mod, config, w.r, seats.map(s => s.id))
  if (cells.length !== w.e.length) throw new ImportError('incoherent', 'cells')
  const entries: Record<string, Entry> = {}
  cells.forEach(({ key, dry }, i) => {
    const value = w.e[i]
    if (value === 'x') entries[key] = { value: 0, struck: true }
    else if (typeof value === 'number') entries[key] = dry ? { value, dry: true } : { value }
  })
  const match: Match = {
    id: 'snapshot', gameId: w.g, rulesVersion: w.r, config, status: w.f ? 'finished' : 'active', title: w.t, seats, entries,
    journal: [], result: null, createdAt: w.d, updatedAt: w.d, finishedAt: w.f ? w.d : null,
  }
  const check = mod.verify(match)
  if (!check.ok) throw new ImportError('incoherent', check.reason)
  return { match: { ...match, result: w.f ? mod.result(match) : null }, takenAt: w.d }
}
