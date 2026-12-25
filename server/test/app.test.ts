import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, test } from 'node:test'
import { createApp } from '../src/app.ts'
import { sha } from '../src/crypto.ts'
import { openDb } from '../src/db.ts'

const APP = 'https://appli.test/last-one/'
let base = '', clock = 0, server: ReturnType<typeof createApp>, db: ReturnType<typeof openDb>
let mails: { to: string; kind: string; code?: string }[] = []
let googleUser = { sub: 'g1', email: 'Lea@Exemple.fr' }

const start = async () => {
  clock = 1_800_000_000_000
  mails = []
  db = openDb(':memory:')
  server = createApp({
    config: { publicUrl: 'https://api.test', returnUrls: [APP, 'lastone://auth'], origins: ['https://appli.test'], trustProxy: true, googleId: 'cid' },
    db, now: () => clock,
    mail: async (to, kind, _l, code) => void mails.push({ to, kind, code }),
    google: async code => { if (code === 'bad') throw new Error('refus'); return googleUser },
  })
  await new Promise<void>(r => server.listen(0, r))
  base = `http://localhost:${(server.address() as AddressInfo).port}`
}
beforeEach(async () => { server?.close(); server?.closeAllConnections(); await start() })
after(() => { server.close(); server.closeAllConnections() })

const call = async (method: string, path: string, body?: unknown, token?: string, ip = '1.1.1.1') => {
  const r = await fetch(base + path, { method, redirect: 'manual', headers: { 'x-forwarded-for': ip, origin: 'https://appli.test', ...(token && { authorization: `Bearer ${token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  return { status: r.status, headers: r.headers, ...(text ? JSON.parse(text) : {}) }
}
const signup = async (email = 'lea@exemple.fr', password = 'motdepasse') => {
  await call('POST', '/api/signup', { email, password })
  return call('POST', '/api/verify', { email, code: mails.at(-1)!.code })
}
const doc = (key: string, at: number, body: unknown = { v: at }) => ({ key, at, body })

test('inscription par code, puis connexion', async () => {
  const s = await signup(' Lea@Exemple.fr ')
  assert.equal(s.user.email, 'lea@exemple.fr')
  assert.equal((await call('GET', '/api/me', undefined, s.token)).id, s.user.id)
  assert.equal((await call('POST', '/api/login', { email: 'lea@exemple.fr', password: 'motdepasse' })).status, 200)
  assert.equal((await call('POST', '/api/login', { email: 'lea@exemple.fr', password: 'mauvais!!' })).error, 'badLogin')
  assert.equal((await call('POST', '/api/login', { email: 'inconnu@exemple.fr', password: 'motdepasse' })).error, 'badLogin')
})
test('ni mot de passe, ni code, ni jeton en clair dans la base', async () => {
  const s = await signup()
  await call('POST', '/api/forgot', { email: 'lea@exemple.fr' })
  const dump = JSON.stringify(['users', 'codes', 'sessions'].map(t => db.prepare(`SELECT * FROM ${t}`).all()))
  for (const secret of ['motdepasse', s.token, `"${mails.at(-1)!.code}"`]) assert.ok(!dump.includes(secret))
})
test('une inscription sur une adresse prise ne révèle rien et ne change rien', async () => {
  await signup()
  const again = await call('POST', '/api/signup', { email: 'lea@exemple.fr', password: 'autre-passe' })
  assert.deepEqual([again.status, again.pending, mails.at(-1)!.kind], [200, true, 'exists'])
  assert.equal((await call('POST', '/api/login', { email: 'lea@exemple.fr', password: 'autre-passe' })).status, 401)
  const n = mails.length
  assert.equal((await call('POST', '/api/forgot', { email: 'inconnu@exemple.fr' })).pending, true)
  assert.equal(mails.length, n)
})
test('un code expire, se bloque après 5 essais et ne sert qu’une fois', async () => {
  const email = 'lea@exemple.fr'
  await call('POST', '/api/signup', { email, password: 'motdepasse' })
  const good = mails.at(-1)!.code!
  const wrong = good === '000000' ? '111111' : '000000'
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/verify', { email, code: wrong })).error, 'badCode')
  assert.equal((await call('POST', '/api/verify', { email, code: good })).error, 'badCode')
  await call('POST', '/api/signup', { email, password: 'motdepasse' })
  clock += 16 * 60_000
  assert.equal((await call('POST', '/api/verify', { email, code: mails.at(-1)!.code })).error, 'badCode')
  await signup()
  assert.equal((await call('POST', '/api/verify', { email, code: mails.at(-1)!.code })).error, 'badCode')
})
test('changer de mot de passe ferme les autres sessions', async () => {
  const s = await signup()
  await call('POST', '/api/forgot', { email: 'lea@exemple.fr' })
  const r = await call('POST', '/api/reset', { email: 'lea@exemple.fr', code: mails.at(-1)!.code, password: 'nouveau-passe' })
  assert.equal(r.status, 200)
  assert.equal((await call('GET', '/api/me', undefined, s.token)).status, 401)
  assert.equal((await call('GET', '/api/me', undefined, r.token)).status, 200)
  assert.equal((await call('POST', '/api/login', { email: 'lea@exemple.fr', password: 'motdepasse' })).status, 401)
})
test('refuse adresses et mots de passe invalides', async () => {
  for (const email of ['x', 'a@b', 'a b@c.fr', 'a@c.fr,b@c.fr', 'a@c.fr\nBcc: z@z.fr']) assert.equal((await call('POST', '/api/signup', { email, password: 'motdepasse' })).error, 'badEmail', email)
  assert.equal((await call('POST', '/api/signup', { email: 'a@b.fr', password: 'court' })).error, 'weakPassword')
  assert.equal(mails.length, 0)
})
test('limite les essais de mot de passe et les e-mails', async () => {
  await signup()
  let last
  for (let i = 0; i < 9; i++) last = await call('POST', '/api/login', { email: 'lea@exemple.fr', password: 'mauvais!!' })
  assert.equal(last!.status, 429)
  assert.equal((await call('POST', '/api/login', { email: 'lea@exemple.fr', password: 'motdepasse' }, undefined, '2.2.2.2')).status, 200)
  for (let i = 0; i < 5; i++) last = await call('POST', '/api/forgot', { email: 'lea@exemple.fr' })
  assert.equal(last!.status, 429)
})
test('Google : connexion, puis rattachement au compte e-mail existant', async () => {
  const s = await signup()
  const verifier = 'v'.repeat(43)
  const go = async (verif = verifier, back = APP) => {
    const r = await call('GET', `/api/google/start?return=${encodeURIComponent(back)}&challenge=${sha(verifier)}`)
    const to = new URL(r.headers.get('location')!)
    assert.equal(to.searchParams.get('redirect_uri'), 'https://api.test/api/google/callback')
    const cb = await call('GET', `/api/google/callback?code=ok&state=${to.searchParams.get('state')}`)
    const landing = cb.headers.get('location')!
    assert.ok(landing.startsWith(`${back}#/auth/`))
    const ticket = landing.split('/auth/').at(-1)!
    return { ticket, res: await call('POST', '/api/google/exchange', { ticket, verifier: verif }), state: to.searchParams.get('state') }
  }
  const a = await go()
  assert.equal(a.res.user.id, s.user.id)
  assert.equal((await call('POST', '/api/google/exchange', { ticket: a.ticket, verifier })).error, 'badCode', 'usage unique')
  assert.equal((await call('GET', `/api/google/callback?code=ok&state=${a.state}`)).error, 'badState')
  assert.equal((await go('x'.repeat(43))).res.error, 'badCode', 'ticket intercepté')
  assert.equal((await go(verifier, 'lastone://auth')).res.status, 200)
})
test('Google : refuse un retour non autorisé, gère un refus', async () => {
  assert.equal((await call('GET', `/api/google/start?return=https://pirate.test/&challenge=${sha('x')}`)).error, 'badReturn')
  const r = await call('GET', `/api/google/start?return=${encodeURIComponent(APP)}&challenge=${sha('x')}`)
  const cb = await call('GET', `/api/google/callback?code=bad&state=${new URL(r.headers.get('location')!).searchParams.get('state')}`)
  assert.equal(cb.headers.get('location'), `${APP}#/auth/cancelled`)
})
test('synchronise deux téléphones, la modification la plus récente gagne', async () => {
  const a = await signup()
  const b = await call('POST', '/api/login', { email: 'lea@exemple.fr', password: 'motdepasse' })
  const sync = (t: string, since: number, ...changes: unknown[]) => call('POST', '/api/sync', { since, changes }, t)
  const one = await sync(a.token, 0, doc('match:m1', 100), doc('player:p1', 100))
  assert.equal(one.rev, 2)
  assert.deepEqual((await sync(b.token, 0)).changes.map((c: any) => c.key), ['match:m1', 'player:p1'])
  await sync(b.token, 2, doc('match:m1', 200))
  const late = await sync(a.token, 2, doc('match:m1', 150))
  assert.deepEqual(late.changes, [doc('match:m1', 200)])
  const gone = await sync(a.token, late.rev, { key: 'match:m1', at: 300, body: null })
  assert.equal((await sync(b.token, late.rev)).changes[0].body, null)
  assert.deepEqual((await sync(b.token, gone.rev)).changes, [])
  assert.equal((await sync(b.token, 999)).reset, true)
})
test('une horloge en avance ne bloque pas les suivantes', async () => {
  const { token } = await signup()
  await call('POST', '/api/sync', { since: 0, changes: [doc('match:m1', clock * 2, 'futur')] }, token)
  clock += 1000
  const r = await call('POST', '/api/sync', { since: 1, changes: [doc('match:m1', clock, 'ensuite')] }, token)
  assert.equal(r.changes[0].body, 'ensuite')
})
test('pagine un gros historique', async () => {
  const { token } = await signup()
  for (let p = 0; p < 2; p++) await call('POST', '/api/sync', { since: 1e6, changes: Array.from({ length: 150 }, (_, i) => doc(`match:m${p}-${i}`, 5)) }, token)
  const first = await call('POST', '/api/sync', { since: 0, changes: [] }, token)
  const second = await call('POST', '/api/sync', { since: first.rev, changes: [] }, token)
  assert.deepEqual([first.changes.length, first.more, second.changes.length, second.more], [200, true, 100, false])
})
test('isole les comptes, exige une session et supprime tout', async () => {
  const a = await signup(), b = await signup('bob@exemple.fr')
  await call('POST', '/api/sync', { since: 0, changes: [doc('match:m1', 1)] }, a.token)
  assert.deepEqual((await call('POST', '/api/sync', { since: 0, changes: [] }, b.token)).changes, [])
  assert.equal((await call('POST', '/api/sync', { since: 0, changes: [] })).status, 401)
  for (const bad of [{}, { since: -1, changes: [] }, { since: 0, changes: [doc('autre:x', 1)] }, { since: 0, changes: [null] }]) assert.equal((await call('POST', '/api/sync', bad, a.token)).status, 400)
  assert.equal((await call('POST', '/api/sync', { since: 0, changes: [doc('match:x', 1, 'x'.repeat(600_000))] }, a.token)).status, 413)
  await call('DELETE', '/api/account', undefined, a.token)
  assert.equal((await call('GET', '/api/me', undefined, a.token)).status, 401)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM docs').get()!.n, 0)
})
test('CORS réservé à l’appli', async () => {
  const from = async (origin: string) => (await fetch(`${base}/health`, { headers: { origin } })).headers.get('access-control-allow-origin')
  assert.equal(await from('https://appli.test'), 'https://appli.test')
  assert.equal(await from('https://pirate.test'), null)
})

const game = (more: object = {}) => ({ v: 1, doc: { id: 'm1', gameId: 'yams', rulesVersion: 1, config: {}, createdAt: 1, status: 'active', seats: [{ id: 's0', playerId: 'p1', name: 'Léa' }], entries: {}, ...more } })
const shared = async () => {
  const s = await signup()
  await call('POST', '/api/sync', { since: 0, changes: [doc('match:m1', 5, game())] }, s.token)
  return { s, token: (await call('POST', '/api/share', { matchId: 'm1' }, s.token)).token as string }
}
const live = (token: string, rev = 0, body?: unknown, as?: string) => call('POST', '/api/live', { token, rev, body }, as, '9.9.9.9')

test('partage : un invité sans compte lit et modifie, le propriétaire le reçoit', async () => {
  const { s, token } = await shared()
  const seen = await live(token)
  assert.deepEqual([seen.status, seen.owner, seen.body], [200, false, game()])
  assert.equal((await live(token, seen.rev)).body, null, 'rien de neuf')
  const next = game({ entries: { a: 1 } })
  const w = await live(token, seen.rev, next)
  assert.equal(w.saved, true)
  assert.equal((await live(token, 0, undefined, s.token)).owner, true)
  const sync = await call('POST', '/api/sync', { since: seen.rev, changes: [] }, s.token)
  assert.deepEqual(sync.changes, [{ key: 'match:m1', at: w.at, body: next }])
  assert.deepEqual(sync.shares, [{ matchId: 'm1', token }])
  assert.equal((await call('POST', '/api/share', { matchId: 'm1' }, s.token)).token, token, 'même QR code')
})
test('partage : deux saisies en même temps, la seconde reçoit la première au lieu de l’écraser', async () => {
  const { token } = await shared()
  const { rev } = await live(token)
  await live(token, rev, game({ entries: { a: 1 } }))
  const late = await live(token, rev, game({ entries: { b: 2 } }))
  assert.deepEqual([late.saved, late.body.doc.entries], [false, { a: 1 }])
  assert.equal((await live(token, late.rev, game({ entries: { a: 1, b: 2 } }))).saved, true)
})
test('partage : terminée, la partie n’est plus modifiable que par son propriétaire', async () => {
  const { s, token } = await shared()
  const { rev } = await live(token)
  const end = await live(token, rev, game({ status: 'finished' }))
  assert.equal(end.saved, true)
  assert.equal((await live(token, end.rev, game({ status: 'active' }))).saved, false)
  assert.equal((await live(token, end.rev, game({ status: 'finished', title: 'x' }), s.token)).saved, true)
})
test('partage : un invité ne peut changer ni les joueurs, ni le jeu, ni une autre fiche', async () => {
  const { token } = await shared()
  const { rev } = await live(token)
  for (const bad of [game({ id: 'm2' }), game({ seats: [] }), game({ gameId: '421' }), game({ createdAt: 2 }), { v: 1 }, null, 'x', { v: 'x', doc: game().doc }]) assert.equal((await live(token, rev, bad)).status, 400)
  assert.equal((await live(token, -1)).status, 400)
  assert.equal((await live(token, rev, game({ entries: 'x'.repeat(600_000) }))).status, 413)
  assert.equal((await live(token)).rev, rev)
})
test('partage : arrêt, suppression, expiration, comptes séparés', async () => {
  const { s, token } = await shared()
  const b = await signup('bob@exemple.fr')
  assert.equal((await call('POST', '/api/share', { matchId: 'm1' }, b.token)).status, 404)
  assert.equal((await call('POST', '/api/share', { matchId: 'm1' })).status, 401)
  await call('POST', '/api/unshare', { matchId: 'm1' }, b.token)
  assert.equal((await live(token)).status, 200)
  await call('POST', '/api/unshare', { matchId: 'm1' }, s.token)
  assert.deepEqual([(await live(token)).status, (await live(token)).error], [404, 'gone'])
  const second = (await call('POST', '/api/share', { matchId: 'm1' }, s.token)).token
  assert.notEqual(second, token)
  clock += 31 * 86_400_000
  assert.equal((await live(second)).error, 'gone')
  const third = (await call('POST', '/api/share', { matchId: 'm1' }, s.token)).token
  assert.notEqual(third, second)
  await call('POST', '/api/sync', { since: 0, changes: [{ key: 'match:m1', at: clock, body: null }] }, s.token)
  assert.equal((await live(third)).error, 'gone')
  assert.equal((await live('x'.repeat(43))).error, 'gone')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shares').get()!.n, 0)
})
