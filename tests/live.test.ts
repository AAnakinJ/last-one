import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LiveGame, liveToken, liveUrl, replay, type LiveView, type Pending } from '../src/account/live'
import { finishMatch } from '../src/core/engine'
import type { Match } from '../src/core/types'
import { g421 } from '../src/modules/g421'
import { yams } from '../src/modules/yams'
import { yams6 } from '../src/modules/yams6'
import { rebuildJournal, seatPlayers, snapshotId } from '../src/share/adopt'
import { decodeSnapshot, encodeSnapshot } from '../src/share/qr'
import { parseMatch } from '../src/storage/schema'
import { k, people, play, set, start, strike } from './helpers'

const TOKEN = 't'.repeat(43)
/** Faux serveur : même règle que le vrai, écrire seulement sur la dernière révision. */
let doc: Match | null, rev = 0, net: 'ok' | 'down' | 'lost' = 'ok', writes = 0
const answer = (o: object, status = 200) => new Response(JSON.stringify(o), { status })
beforeEach(() => {
  doc = start(yams, 'A', 'B')
  rev = 1; net = 'ok'; writes = 0
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (net === 'down') throw new TypeError('hors ligne')
    const b = JSON.parse(init.body as string)
    const owner = (init.headers as Record<string, string>).Authorization === 'Bearer moi'
    if (!doc) return answer({ error: 'gone' }, 404)
    const can = b.body && b.rev === rev && (owner || doc.status !== 'finished')
    if (can) { doc = b.body.doc; rev++; writes++ }
    if (net === 'lost') throw new TypeError('réponse perdue')
    return answer({ id: 'm1', owner, saved: Boolean(can), rev, at: 1000 + rev, body: can || b.rev === rev ? null : { v: 1, doc } })
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

const open = (owner = false, pending: Pending[] = [], from: Match | null = null) => {
  const log = { kept: pending, refused: [] as string[], views: [] as LiveView[], at: null as number | null }
  const game = new LiveGame(TOKEN, {
    session: () => (owner ? 'moi' : undefined), changed: (v, at) => { log.views.push(v); log.at = at }, keep: p => { log.kept = p }, refused: r => log.refused.push(r),
  }, pending, from)
  const close = game.subscribe(() => {})
  return { game, log, close }
}
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const A = k('main', 'yams'), B = k('main', 'yams', 's1')

describe('direct', () => {
  it('reconnaît ses liens', () => {
    expect(liveToken(liveUrl('https://x.fr/', TOKEN))).toBe(TOKEN)
    expect(liveToken('https://x.fr/#s=abc')).toBeNull()
  })
  it('montre à l’un la saisie de l’autre', async () => {
    const a = open(), b = open()
    await wait()
    expect(a.game.act(set(A, 50))).toBeNull()
    expect(a.game.view.match!.entries[A]?.value).toBe(50)
    await wait(2100)
    expect(b.game.view).toMatchObject({ status: 'live', pending: 0, match: { entries: { [A]: { value: 50 } } } })
    expect(a.log.kept).toEqual([])
  })
  it('garde deux saisies faites au même moment', async () => {
    const a = open(), b = open()
    await wait()
    a.game.act(set(A, 50))
    b.game.act(set(B, 50))
    await wait(2100)
    for (const x of [a, b]) expect(Object.keys(x.game.view.match!.entries).sort()).toEqual([A, B])
    expect(parseMatch({ v: 1, doc }, 'm1').journal).toHaveLength(2)
  })
  it('garde une saisie faite pendant l’envoi d’une autre', async () => {
    const a = open()
    await wait()
    a.game.act(set(A, 50)); a.game.act(set(B, 50)); a.game.act(set(k('main', 'full'), 25))
    await wait(100)
    expect(Object.keys(doc!.entries)).toHaveLength(3)
    expect(a.game.view.pending).toBe(0)
  })
  it('hors ligne : garde les saisies, puis les envoie, même après fermeture de l’appli', async () => {
    const a = open()
    await wait()
    net = 'down'
    a.game.act(set(A, 50))
    await wait(100)
    expect(a.game.view).toMatchObject({ status: 'offline', pending: 1, match: { entries: { [A]: { value: 50 } } } })
    doc = play(yams, doc!, set(B, 50)); rev++
    net = 'ok'
    const again = open(false, a.log.kept)
    await wait(100)
    expect(Object.keys(doc!.entries).sort()).toEqual([A, B])
    expect(again.log.kept).toEqual([])
  })
  it('réponse perdue : la saisie n’est pas comptée deux fois', async () => {
    const a = open()
    await wait()
    net = 'lost'
    a.game.act(set(A, 50))
    await wait(100)
    net = 'ok'
    await wait(6000)
    expect(doc!.journal).toHaveLength(1)
    expect(a.game.view).toMatchObject({ status: 'live', pending: 0 })
  })
  it('n’annule jamais la saisie d’un autre arrivée entre-temps', async () => {
    const a = open()
    await wait()
    a.game.act(set(A, 50))
    await wait(100)
    const mine = doc!.journal[0]!
    doc = play(yams, doc!, set(B, 50)); rev++
    a.game.act({ type: 'undo', key: mine.key, at: mine.at })
    await wait(100)
    expect(Object.keys(doc!.entries).sort()).toEqual([A, B])
    expect(a.game.view.pending).toBe(0)
  })
  it('annule la dernière saisie', async () => {
    const a = open()
    await wait()
    a.game.act(set(A, 50))
    const last = a.game.view.match!.journal[0]!
    a.game.act({ type: 'undo', key: last.key, at: last.at })
    await wait(100)
    expect(doc!.entries).toEqual({})
  })
  it('signale une saisie que les règles refusent après celle d’un autre', async () => {
    doc = start(yams6, 'A')
    const cell = k('down', 'n1')
    const a = open()
    await wait()
    a.game.act(set(cell, 3))
    await wait(100)
    doc = { ...start(yams6, 'A') }; rev++
    a.game.act(set(k('down', 'n2'), 6))
    await wait(100)
    expect(a.log.refused).toEqual(['forcedOrder'])
    expect(a.game.view).toMatchObject({ pending: 0, match: { entries: {} } })
  })
  it('terminée : un invité ne modifie plus, le propriétaire corrige', async () => {
    const guest = open(), owner = open(true)
    await wait()
    guest.game.act(set(A, 50))
    guest.game.act({ type: 'finish', title: 'Finale' })
    await wait(2100)
    expect(doc).toMatchObject({ status: 'finished', title: 'Finale', result: { winnerSeatIds: ['s0'] } })
    guest.game.act(set(B, 50))
    owner.game.act(set(B, 50))
    await wait(2100)
    expect(guest.game.view).toMatchObject({ pending: 0, match: { result: { winnerSeatIds: ['s0', 's1'] } } })
  })
  it('partage arrêté ou fiche illisible', async () => {
    const a = open()
    await wait()
    const good = doc!
    doc = { ...good, entries: { [A]: { value: 3 } } }; rev++
    await wait(2100)
    expect(a.game.view).toMatchObject({ status: 'unreadable', match: { entries: {} } })
    doc = good; rev++
    await wait(5100)
    expect(a.game.view.status).toBe('live')
    doc = null
    await wait(2100)
    expect(a.game.view.status).toBe('gone')
  })
  it('ne demande plus rien une fois fermée', async () => {
    const a = open()
    await wait()
    a.close()
    await wait(2100)
    const calls = vi.fn(async () => answer({}))
    vi.stubGlobal('fetch', calls)
    await wait(20_000)
    expect(calls).not.toHaveBeenCalled()
  })
  it('rejouer deux fois les mêmes saisies ne change rien', () => {
    const list: Pending[] = [{ action: set(A, 50), at: 5 }, { action: { type: 'finish', title: '' }, at: 6 }]
    const once = replay(doc!, list, true).match
    expect(replay(once, list, true).match).toEqual(once)
  })
})

describe('ajout à mes parties', () => {
  const wrap = (m: Match) => JSON.parse(JSON.stringify({ v: 1, doc: m }))
  it('refait un journal valide depuis un QR code hors ligne, colonnes forcées comprises', async () => {
    const { rows } = yams6.sheet({}, yams6.rulesVersion)
    if (rows === 'open') throw new Error()
    let m = start(yams6, 'A', 'B')
    for (const r of [...rows].reverse()) m = play(yams6, m, strike(k('up', r.id)))
    m = play(yams6, m, strike(k('down', 'n1')), set(k('dry', 'full'), 25, true))
    for (const [mod, match] of [[yams6, m], [g421, play(g421, start(g421, 'A', 'B'), set(k('main', 'r1'), 4), set(k('main', 'r2'), -7))]] as const) {
      const enc = encodeSnapshot(mod, finishMatch(mod, match, 'Finale', 9), 'https://x.fr/', 50)
      if (!enc.ok) throw new Error()
      const read = decodeSnapshot(enc.url).match
      const id = await snapshotId(read)
      const full = { ...rebuildJournal(read, 50), id }
      expect(parseMatch(wrap(full), id).entries).toEqual(read.entries)
      expect(full.result).toEqual(read.result)
      expect(await snapshotId(decodeSnapshot((encodeSnapshot(mod, finishMatch(mod, match, 'Finale', 9), 'https://x.fr/', 99) as { url: string }).url).match)).toBe(id)
    }
  })
  it('retrouve les joueurs connus et crée les autres', () => {
    let n = 0
    const { seated, created } = seatPlayers(['a', 'Zoé', 'A'], people('A', 'B'), 1, () => `n${n++}`)
    expect(seated.map(p => p.id)).toEqual(['p-A', 'n0', 'n1'])
    expect(created.map(p => p.name)).toEqual(['Zoé', 'A'])
  })
})
