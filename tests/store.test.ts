import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { canReload } from '../src/fresh'
import { parseMatch } from '../src/storage/schema'
import { Storage } from '../src/storage/db'
import { yams } from '../src/modules/yams'
import { k, play, set, start } from './helpers'

/** Faux serveur : un seul compte, mêmes réponses que le vrai pour la synchronisation et le partage. */
let docs: Map<string, { at: number; rev: number; body: any }>, rev = 0, down = 0, signedOut = false, calls: string[] = []
const answer = (o: object, status = 200) => new Response(JSON.stringify(o), { status })
const put = (key: string, body: unknown, at = Date.now()) => docs.set(key, { at, rev: ++rev, body })
let store: typeof import('../src/ui/store')
let current: () => any
const page = new EventTarget() as EventTarget & { visibilityState: string }
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(async () => {
  docs = new Map(); rev = 0; down = 0; signedOut = false; calls = []
  page.visibilityState = 'visible'
  indexedDB = new IDBFactory()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.stubEnv('VITE_API_URL', 'https://api.test')
  vi.stubGlobal('__APP_VERSION__', 'test')
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('addEventListener', () => {})
  const local = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => local.set(k, v), removeItem: (k: string) => local.delete(k) })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname, b = JSON.parse(init.body as string)
    calls.push(path)
    if (down > 0) { down--; throw new TypeError('Load failed') }
    if (signedOut) return answer({ error: 'signedOut' }, 401)
    if (path === '/api/share') return docs.get(`match:${b.matchId}`)?.body ? answer({ token: 't'.repeat(43) }) : answer({ error: 'gone' }, 404)
    for (const c of b.changes) if ((docs.get(c.key)?.at ?? -1) < c.at) put(c.key, c.body, c.at)
    const news = [...docs].filter(([, d]) => d.rev > b.since).map(([key, d]) => ({ key, at: d.at, body: d.body }))
    return answer({ reset: false, rev, more: false, changes: news })
  })
  vi.resetModules()
  vi.doMock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }))
  store = await import('../src/ui/store')
  current = store.useStore
  await vi.waitFor(async () => { await store.init(); expect(current().phase).toBe('ready') })
  await store.signIn({ token: 'jeton', user: { id: 'moi', email: 'moi@test' } })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.doUnmock('react') })

const game = () => play(yams, start(yams, 'A', 'B'), set(k('main', 'full'), 25))
const saved = (m: { id: string }) => ({ v: 1, doc: m })

it('reçoit sans rien toucher ce qui change sur un autre appareil', async () => {
  const m = game()
  put(`match:${m.id}`, saved(m))
  expect(parseMatch(saved(m), m.id).id).toBe(m.id)
  await wait(6000)
  await vi.waitFor(() => expect(current().matches.map((x: any) => x.id)).toEqual([m.id]))
})

it('réessaie après un réveil sans réseau, et se tait en arrière-plan', async () => {
  down = 1
  await wait(5100)
  const m = game()
  put(`match:${m.id}`, saved(m))
  await wait(15_100)
  await vi.waitFor(() => expect(current().matches).toHaveLength(1))
  page.visibilityState = 'hidden'
  await wait(6000)
  const n = calls.length
  await wait(60_000)
  expect(calls.length).toBe(n)
})

it('partage malgré une première requête perdue', async () => {
  const id = store.startMatch('yams', ['A', 'B'])
  down = 1
  expect(await store.share(id)).toBe(null)
  expect(current().shares[id]).toBe('t'.repeat(43))
})

it('partage une partie que le serveur a perdue', async () => {
  const id = store.startMatch('yams', ['A', 'B'])
  await store.syncNow()
  docs.clear()
  expect(await store.share(id)).toBe(null)
})

it('dit pourquoi le direct ne démarre pas', async () => {
  const id = store.startMatch('yams', ['A', 'B'])
  down = 9
  expect(await store.share(id)).toBe('offline')
  down = 0
  signedOut = true
  expect(await store.share(id)).toBe('signedOut')
  expect(current().meta.account.expired).toBe(true)
})

it('rouvre la base coupée par la veille, sans perdre ni mélanger les écritures', async () => {
  const s = await Storage.open('coupee')
  ;(s as any).db.close()
  const m = game()
  await Promise.all([s.write({ matches: [{ ...m, title: 'ancien' }] }), s.write({ matches: [{ ...m, title: 'récent' }] })])
  expect((await s.load()).matches.map(x => x.title)).toEqual(['récent'])
})

it('ne recharge jamais pendant une saisie', () => {
  for (const h of ['', '#/', '#/m/abc', '#/g/yams', '#l=abc', '#s=abc']) expect(canReload(h), h).toBe(true)
  for (const h of ['#/new/yams', '#/login', '#/auth/xyz', '#/scan', '#/settings']) expect(canReload(h), h).toBe(false)
})
