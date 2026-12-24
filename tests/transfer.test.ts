import 'fake-indexeddb/auto'
import jsQR from 'jsqr'
import qrcode from 'qrcode-generator'
import { deflateSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { finishMatch } from '../src/core/engine'
import type { GameModule, Match } from '../src/core/types'
import { g421 } from '../src/modules/g421'
import { MODULES } from '../src/modules/registry'
import { yams } from '../src/modules/yams'
import { yams6 } from '../src/modules/yams6'
import { decodeSnapshot, encodeSnapshot } from '../src/share/qr'
import { exportBackup, parseBackup } from '../src/storage/backup'
import { Storage } from '../src/storage/db'
import { ImportError, migrate, type BackupData } from '../src/storage/schema'
import { k, people, play, set, start, strike } from './helpers'

const URL_BASE = 'https://exemple.github.io/last-one/'
let seed = 7
const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n

/** Remplit toutes les cases avec des valeurs plausibles, quelques-unes barrées. */
function fill(mod: GameModule, names: string[]): Match {
  let m = start(mod, ...names)
  const { columns, rows } = mod.sheet({}, mod.rulesVersion)
  for (const seat of m.seats) for (const c of columns) {
    if (rows === 'open') {
      m = play(mod, m, set(k(c.id, 'r1', seat.id), rnd(50) - 10))
      continue
    }
    for (const row of c.order === 'up' ? [...rows].reverse() : rows) {
      const i = row.input
      const value = i.kind === 'fixed' ? i.value : i.kind === 'choice' ? i.values[rnd(5)]! : i.min + rnd(i.max - i.min + 1)
      const action = set(k(c.id, row.id, seat.id), value, c.requiresDry)
      m = play(mod, m, rnd(7) === 0 || !mod.validate(m, action).ok ? strike(action.key) : action)
    }
  }
  return m
}
const code = (fn: () => unknown) => {
  try { fn() } catch (e) { return e instanceof ImportError ? e.code : `autre: ${e}` }
  return 'accepté'
}
const NAMES = ['Élodie', 'Jean-Baptiste', 'Zoé', 'Maximilien', 'Noémie', 'Théo', 'Anaïs', 'Gwenaël', 'Inès', 'Bartholomé']

describe('QR', () => {
  it.each(MODULES.map(m => [m.id, m] as const))('aller-retour %s, plein et au maximum de joueurs', (_id, mod) => {
    const names = NAMES.slice(0, mod.players.max)
    const m = finishMatch(mod, fill(mod, names), 'Soirée d’été', 9)
    const enc = encodeSnapshot(mod, m, URL_BASE, 9)
    if (!enc.ok) throw new Error(`trop gros : ${enc.size}`)
    console.info(`${mod.id} : ${enc.url.length} caractères pour ${names.length} joueurs`)
    const { match } = decodeSnapshot(enc.url)
    expect(match.seats.map(s => s.name)).toEqual(names)
    expect(match.result).toEqual(m.result)
    expect(match.journal).toEqual([])
    if (mod.scoring === 'grid') expect(match.entries).toEqual(m.entries)
  })
  it('survit à une vraie image de QR', () => {
    const m = fill(yams6, NAMES.slice(0, 4))
    const enc = encodeSnapshot(yams6, m, URL_BASE, 9)
    if (!enc.ok) throw new Error('trop gros')
    const qr = qrcode(0, 'L')
    qr.addData(enc.url)
    qr.make()
    const scale = 4, quiet = 4, size = (qr.getModuleCount() + 2 * quiet) * scale
    const px = new Uint8ClampedArray(size * size * 4).fill(255)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = Math.floor(y / scale) - quiet, c = Math.floor(x / scale) - quiet
      if (r >= 0 && c >= 0 && r < qr.getModuleCount() && c < qr.getModuleCount() && qr.isDark(r, c)) px.set([0, 0, 0], (y * size + x) * 4)
    }
    expect(decodeSnapshot(jsQR(px, size, size)!.data).match.entries).toEqual(m.entries)
  })
  it('signale un tableau trop gros', () => {
    const m = fill(yams6, NAMES.slice(0, 6))
    expect(encodeSnapshot(yams6, m, 'https://x.fr/' + 'a'.repeat(1200), 9).ok).toBe(false)
  })
  it('refuse les contenus malformés, incohérents ou trop récents', () => {
    const wire = { schemaVersion: 1, g: 'yams', r: 1, c: {}, t: null, f: false, d: 1, n: ['A'], e: Array(13).fill(null) }
    const pack = (o: unknown) => `${URL_BASE}#s=${Buffer.from(deflateSync(strToU8(JSON.stringify(o)))).toString('base64url')}`
    expect(code(() => decodeSnapshot(pack(wire)))).toBe('accepté')
    expect(code(() => decodeSnapshot('https://exemple.fr'))).toBe('malformed')
    expect(code(() => decodeSnapshot(`${URL_BASE}#s=%%%`))).toBe('malformed')
    expect(code(() => decodeSnapshot(pack({ ...wire, plus: 1 })))).toBe('malformed')
    expect(code(() => decodeSnapshot(pack({ ...wire, schemaVersion: 2 })))).toBe('tooNew')
    expect(code(() => decodeSnapshot(pack({ ...wire, g: 'poker' })))).toBe('unknownGame')
    expect(code(() => decodeSnapshot(pack({ ...wire, e: [null] })))).toBe('incoherent')
    expect(code(() => decodeSnapshot(pack({ ...wire, e: [6, ...Array(12).fill(null)] })))).toBe('incoherent')
  })
})

const data = (): BackupData => ({
  players: people('A', 'B'),
  matches: [
    { ...play(yams6, start(yams6, 'A', 'B'), set(k('down', 'n1'), 3), set(k('dry', 'full'), 25, true), strike(k('up', 'under8'))), id: 'm1' },
    { ...finishMatch(g421, play(g421, start(g421, 'A', 'B'), set(k('main', 'r1'), 4)), 'Finale', 5), id: 'm2' },
    { ...finishMatch(yams, play(yams, start(yams, 'B'), set(k('main', 'yams'), 50)), '', 5), id: 'm3' },
  ],
  settings: { locale: 'en' },
})

describe('JSON', () => {
  it('fait un aller-retour complet, journal d’annulation compris', () => {
    const { exportedAt, ...back } = parseBackup(exportBackup(data(), 42))
    expect(exportedAt).toBe(42)
    expect(back).toEqual(data())
  })
  const tampered = (change: (doc: any) => void) => {
    const doc = JSON.parse(exportBackup(data(), 42))
    change(doc)
    return code(() => parseBackup(JSON.stringify(doc)))
  }
  it('refuse tout document malformé ou incohérent', () => {
    expect(code(() => parseBackup('{oups'))).toBe('malformed')
    expect(code(() => parseBackup('[]'))).toBe('malformed')
    expect(tampered(d => { delete d.schemaVersion })).toBe('malformed')
    expect(tampered(d => { d.schemaVersion = 99 })).toBe('tooNew')
    expect(tampered(d => { d.format = 'autre' })).toBe('malformed')
    expect(tampered(d => { d.data.matches[0].extra = 1 })).toBe('malformed')
    expect(tampered(d => { d.data.matches[0].gameId = 'poker' })).toBe('unknownGame')
    expect(tampered(d => { d.data.matches[0].entries['s0:down:n1'].value = 5 })).toBe('incoherent')
    expect(tampered(d => { d.data.matches[0].journal.reverse() })).toBe('accepté') // colonnes indépendantes
    expect(tampered(d => { d.data.matches[0].journal.pop() })).toBe('incoherent')
    expect(tampered(d => { d.data.players.pop() })).toBe('incoherent')
    expect(tampered(d => { d.data.matches[1].title = null })).toBe('incoherent')
  })
  it('recalcule un résultat falsifié', () => {
    const doc = JSON.parse(exportBackup(data(), 42))
    doc.data.matches[1].result.winnerSeatIds = ['s1']
    expect(parseBackup(JSON.stringify(doc)).matches[1]!.result!.winnerSeatIds).toEqual(['s0'])
  })
  it('enchaîne les migrations de version en version', () => {
    const steps = { 1: (d: any) => ({ ...d, b: d.a + 1 }), 2: (d: any) => ({ ...d, c: d.b + 1 }) }
    expect(migrate({ schemaVersion: 1, a: 1 }, steps, 3)).toEqual({ schemaVersion: 3, a: 1, b: 2, c: 3 })
    expect(code(() => migrate({ schemaVersion: 1 }, {}, 2))).toBe('malformed')
  })
})

describe('IndexedDB', () => {
  it('reprend une partie après fermeture', async () => {
    const a = await Storage.open('reprise')
    await a.write({ matches: [data().matches[0]!], players: people('A', 'B') })
    await a.setMeta('initializedAt', 1)
    a.close()
    const b = await Storage.open('reprise')
    const got = await b.load()
    expect(got.matches).toEqual([data().matches[0]])
    expect(got.players).toHaveLength(2)
    expect(got.meta.initializedAt).toBe(1)
  })
  it('détecte une base vidée puis la restaure à l’identique', async () => {
    const file = exportBackup(data(), 42)
    const s = await Storage.open('purge')
    expect((await s.load()).meta.initializedAt).toBeNull()
    await s.write({ matches: [{ ...data().matches[0]!, id: 'ancienne' }] })
    const { exportedAt, ...backup } = parseBackup(file)
    await s.replaceAll(backup, exportedAt, 50)
    const { meta, sync, ...got } = await s.load()
    expect(sync).toEqual([])
    expect(got).toEqual(data())
    expect(meta).toEqual({ initializedAt: 50, lastExportAt: 42, account: null })
  })
})
