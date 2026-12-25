import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Config } from './config.ts'
import { checkPassword, hashPassword, randomCode, randomToken, same, sha } from './crypto.ts'
import type { Db } from './db.ts'
import { googleAuthUrl, type GoogleExchange } from './google.ts'
import type { SendMail } from './mail.ts'

const MIN = 60_000, DAY = 24 * 60 * MIN
const SESSION_MS = 365 * DAY
const MAX_BODY = 4 * 1024 * 1024
const MAX_DOC = 512 * 1024
const MAX_USER_BYTES = 50 * 1024 * 1024
const PAGE = 200
const SHARE_MS = 30 * DAY

class Fail extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}
export interface Deps {
  config: Pick<Config, 'publicUrl' | 'returnUrls' | 'origins' | 'trustProxy'> & { googleId: string | null }
  db: Db
  mail: SendMail | null
  google: GoogleExchange | null
  now?: () => number
}

export function createApp({ config, db, mail, google, now = Date.now }: Deps) {
  const q = <T>(sql: string) => { const s = db.prepare(sql); return { get: (...a: any[]) => s.get(...a) as T | undefined, all: (...a: any[]) => s.all(...a) as T[], run: (...a: any[]) => s.run(...a) } }
  type User = { id: string; email: string; password: string | null; google_sub: string | null; rev: number }
  const userByEmail = q<User>('SELECT * FROM users WHERE email = ?')
  const userBySub = q<User>('SELECT * FROM users WHERE google_sub = ?')
  const insertUser = q('INSERT INTO users (id, email, password, google_sub, created_at) VALUES (?, ?, ?, ?, ?)')
  const putCode = q('INSERT OR REPLACE INTO codes (email, purpose, code, password, tries, expires_at) VALUES (?, ?, ?, ?, 0, ?)')
  const getCode = q<{ code: string; password: string | null; tries: number; expires_at: number }>('SELECT * FROM codes WHERE email = ? AND purpose = ?')
  const failCode = q('UPDATE codes SET tries = tries + 1 WHERE email = ? AND purpose = ?')
  const dropCode = q('DELETE FROM codes WHERE email = ? AND purpose = ?')
  const putSession = q('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
  const getSession = q<User & { token: string; expires_at: number }>('SELECT u.*, s.token, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?')
  const putOauth = q('INSERT INTO oauth (id, challenge, return_url, user_id, expires_at) VALUES (?, ?, ?, ?, ?)')
  const takeOauth = q<{ challenge: string; return_url: string; user_id: string | null; expires_at: number }>('DELETE FROM oauth WHERE id = ? RETURNING *')
  const getDoc = q<{ at: number }>('SELECT at FROM docs WHERE user_id = ? AND key = ?')
  const putDoc = q('INSERT OR REPLACE INTO docs (user_id, key, at, rev, body) VALUES (?, ?, ?, ?, ?)')
  const docsSince = q<{ key: string; at: number; rev: number; body: string | null }>('SELECT key, at, rev, body FROM docs WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?')
  const getFullDoc = q<{ at: number; rev: number; body: string | null }>('SELECT at, rev, body FROM docs WHERE user_id = ? AND key = ?')
  const getShare = q<{ user_id: string; match_id: string }>('SELECT user_id, match_id FROM shares WHERE token = ? AND expires_at > ?')
  const shareOf = q<{ token: string }>('SELECT token FROM shares WHERE user_id = ? AND match_id = ?')
  const sharesOf = q<{ matchId: string; token: string }>('SELECT match_id AS matchId, token FROM shares WHERE user_id = ? AND expires_at > ?')
  const putShare = q('INSERT OR REPLACE INTO shares (token, user_id, match_id, expires_at) VALUES (?, ?, ?, ?)')
  const dropShare = q('DELETE FROM shares WHERE user_id = ? AND match_id = ?')
  const setRev = q('UPDATE users SET rev = ? WHERE id = ?')
  const usedBytes = q<{ n: number }>('SELECT COALESCE(SUM(LENGTH(body)), 0) AS n FROM docs WHERE user_id = ?')

  function transaction<T>(job: () => T): T {
    db.exec('BEGIN IMMEDIATE')
    try {
      const r = job()
      db.exec('COMMIT')
      return r
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }

  /** Compteurs en mémoire : suffisant pour un seul processus. */
  const hits = new Map<string, { n: number; until: number }>()
  function limit(key: string, max: number, windowMs: number) {
    const t = now()
    const h = hits.get(key)
    if (!h || h.until < t) return void hits.set(key, { n: 1, until: t + windowMs })
    if (++h.n > max) throw new Fail(429, 'tooMany')
  }
  const cleaner = setInterval(() => {
    const t = now()
    for (const [k, h] of hits) if (h.until < t) hits.delete(k)
    for (const table of ['codes', 'sessions', 'oauth', 'shares']) db.prepare(`DELETE FROM ${table} WHERE expires_at < ?`).run(t)
  }, 10 * MIN)
  cleaner.unref()

  // ---- lecture stricte des champs
  const str = (v: unknown, max: number, min = 1) => {
    if (typeof v !== 'string' || v.length < min || v.length > max) throw new Fail(400, 'badRequest')
    return v
  }
  const email = (v: unknown) => {
    const e = str(v, 254).trim().toLowerCase()
    if (!/^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/.test(e)) throw new Fail(400, 'badEmail')
    return e
  }
  const newPassword = (v: unknown) => {
    if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw new Fail(400, 'weakPassword')
    return v
  }
  const matchId = (v: unknown) => {
    if (!/^[\w-]{1,64}$/.test(str(v, 64))) throw new Fail(400, 'badRequest')
    return v as string
  }
  /** Fiche { v, doc } envoyée par un invité : il change les cases, le titre et la fin, jamais la partie elle-même. */
  function sameMatch(oldText: string, next: any) {
    const old = JSON.parse(oldText)?.doc
    const fixed = (d: any) => JSON.stringify([d?.id, d?.gameId, d?.rulesVersion, d?.config, d?.createdAt, d?.seats?.map((s: any) => [s?.id, s?.playerId, s?.name])])
    return Number.isSafeInteger(next?.v) && typeof next.doc === 'object' && next.doc !== null && Array.isArray(next.doc.seats) && fixed(old) === fixed(next.doc)
  }
  const localeOf = (v: unknown) => (v === 'en' ? 'en' : 'fr')

  function openSession(user: { id: string; email: string }) {
    const token = randomToken()
    putSession.run(sha(token), user.id, now() + SESSION_MS)
    return { token, user: { id: user.id, email: user.email } }
  }
  const needMail = () => { if (!mail) throw new Fail(404, 'emailDisabled'); return mail }

  /** L'envoi n'est pas attendu : la durée de réponse ne trahit pas l'existence d'un compte. */
  const sendLater = (...args: Parameters<SendMail>) => void needMail()(...args).catch(e => console.error('envoi e-mail impossible :', (e as Error).message))

  function useCode(mailAddress: string, purpose: 'verify' | 'reset', code: unknown) {
    const row = getCode.get(mailAddress, purpose)
    if (!row || row.expires_at < now() || row.tries >= 5) throw new Fail(400, 'badCode')
    if (!same(row.code, sha(`${mailAddress}:${str(code, 6, 6)}`))) {
      failCode.run(mailAddress, purpose)
      throw new Fail(400, 'badCode')
    }
    dropCode.run(mailAddress, purpose)
    return row
  }

  type Ctx = { body: Record<string, unknown>; ip: string; url: URL; user: () => User & { token: string }; guest: () => string | null }
  const routes: Record<string, (c: Ctx) => unknown> = {
    'GET /health': () => ({ ok: true }),
    'GET /api/config': () => ({ email: Boolean(mail), google: Boolean(google) }),

    'POST /api/signup': async ({ body, ip }) => {
      needMail()
      const to = email(body.email), locale = localeOf(body.locale)
      const password = newPassword(body.password)
      limit(`mail-ip:${ip}`, 10, 60 * MIN)
      limit(`mail:${to}`, 4, 60 * MIN)
      const hashed = await hashPassword(password)
      if (userByEmail.get(to)) sendLater(to, 'exists', locale)
      else {
        const code = randomCode()
        putCode.run(to, 'verify', sha(`${to}:${code}`), hashed, now() + 15 * MIN)
        sendLater(to, 'verify', locale, code)
      }
      return { pending: true }
    },
    'POST /api/verify': ({ body, ip }) => {
      limit(`code:${ip}`, 30, 15 * MIN)
      const to = email(body.email)
      const row = useCode(to, 'verify', body.code)
      if (userByEmail.get(to)) throw new Fail(400, 'badCode')
      const user = { id: randomUUID(), email: to }
      insertUser.run(user.id, to, row.password, null, now())
      return openSession(user)
    },
    'POST /api/login': async ({ body, ip }) => {
      const to = email(body.email), password = str(body.password, 200)
      limit(`login-ip:${ip}`, 30, 15 * MIN)
      limit(`login:${to}:${ip}`, 8, 15 * MIN)
      const user = userByEmail.get(to)
      if (!(await checkPassword(password, user?.password ?? null)) || !user) throw new Fail(401, 'badLogin')
      return openSession(user)
    },
    'POST /api/forgot': ({ body, ip }) => {
      needMail()
      const to = email(body.email)
      limit(`mail-ip:${ip}`, 10, 60 * MIN)
      limit(`mail:${to}`, 4, 60 * MIN)
      if (userByEmail.get(to)) {
        const code = randomCode()
        putCode.run(to, 'reset', sha(`${to}:${code}`), null, now() + 15 * MIN)
        sendLater(to, 'reset', localeOf(body.locale), code)
      }
      return { pending: true }
    },
    'POST /api/reset': async ({ body, ip }) => {
      limit(`code:${ip}`, 30, 15 * MIN)
      const to = email(body.email), password = newPassword(body.password)
      useCode(to, 'reset', body.code)
      const hashed = await hashPassword(password)
      const user = userByEmail.get(to)
      if (!user) throw new Fail(400, 'badCode')
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashed, user.id)
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
      return openSession(user)
    },

    'POST /api/google/exchange': ({ body, ip }) => {
      limit(`code:${ip}`, 30, 15 * MIN)
      const row = takeOauth.get(sha(str(body.ticket, 100)))
      // Le ticket ne vaut rien sans le secret resté dans l'appli qui a lancé la connexion.
      if (!row?.user_id || row.expires_at < now() || !same(row.challenge, sha(str(body.verifier, 100)))) throw new Fail(400, 'badCode')
      return openSession(db.prepare('SELECT id, email FROM users WHERE id = ?').get(row.user_id) as { id: string; email: string })
    },

    'GET /api/me': ({ user }) => { const u = user(); return { id: u.id, email: u.email } },
    'POST /api/logout': ({ user }) => { db.prepare('DELETE FROM sessions WHERE token = ?').run(user().token); return { ok: true } },
    'DELETE /api/account': ({ user }) => { db.prepare('DELETE FROM users WHERE id = ?').run(user().id); return { ok: true } },

    'POST /api/sync': ({ body, user }) => {
      const u = user()
      limit(`sync:${u.id}`, 600, 10 * MIN)
      const since = body.since, changes = body.changes
      if (!Number.isSafeInteger(since) || (since as number) < 0 || !Array.isArray(changes) || changes.length > PAGE) throw new Fail(400, 'badRequest')
      const clean = changes.map((c: any) => {
        if (typeof c !== 'object' || c === null || !/^(match|player):[\w-]{1,64}$/.test(c.key) || !Number.isSafeInteger(c.at) || c.at < 0) throw new Fail(400, 'badRequest')
        const text = c.body === null ? null : JSON.stringify(c.body)
        if (text === undefined || (text && text.length > MAX_DOC)) throw new Fail(413, 'tooBig')
        // Une horloge en avance ne doit pas bloquer les modifications suivantes.
        return { key: c.key as string, at: Math.min(c.at, now()), text }
      })
      return transaction(() => {
        let rev = db.prepare('SELECT rev FROM users WHERE id = ?').get(u.id)!.rev as number
        for (const c of clean) {
          const old = getDoc.get(u.id, c.key)
          if (old && old.at >= c.at) continue
          putDoc.run(u.id, c.key, c.at, ++rev, c.text)
          if (c.text === null && c.key.startsWith('match:')) dropShare.run(u.id, c.key.slice(6))
        }
        setRev.run(rev, u.id)
        if (clean.length && usedBytes.get(u.id)!.n > MAX_USER_BYTES) throw new Fail(413, 'quota')
        const rows = docsSince.all(u.id, since, PAGE)
        return {
          // Curseur plus grand que le serveur (base restaurée) : l'appli doit tout renvoyer.
          reset: (since as number) > rev,
          rev: rows.at(-1)?.rev ?? rev,
          more: rows.length === PAGE,
          changes: rows.map(r => ({ key: r.key, at: r.at, body: r.body === null ? null : JSON.parse(r.body) })),
          shares: sharesOf.all(u.id, now()),
        }
      })
    },

    // ---- partage en direct
    'POST /api/share': ({ body, user }) => {
      const u = user(), id = matchId(body.matchId)
      limit(`share:${u.id}`, 100, 60 * MIN)
      return transaction(() => {
        if (!getFullDoc.get(u.id, `match:${id}`)?.body) throw new Fail(404, 'gone')
        const old = shareOf.get(u.id, id)?.token
        // Un partage expiré ne reprend pas vie : les anciens QR codes restent sans effet.
        const token = old && getShare.get(old, now()) ? old : randomToken()
        putShare.run(token, u.id, id, now() + SHARE_MS)
        return { token }
      })
    },
    'POST /api/unshare': ({ body, user }) => { dropShare.run(user().id, matchId(body.matchId)); return { ok: true } },
    /**
     * Lit la partie, ou l'écrit si `body` est fourni. L'écriture n'est acceptée que sur la dernière révision :
     * sinon l'appli reçoit l'état actuel et y rejoue sa saisie.
     */
    'POST /api/live': ({ body, ip, guest }) => {
      limit(`live:${ip}`, 9000, 10 * MIN)
      const token = str(body.token, 43, 43), text = body.body === undefined ? null : JSON.stringify(body.body)
      if (!Number.isSafeInteger(body.rev) || (body.rev as number) < 0) throw new Fail(400, 'badRequest')
      if (text && text.length > MAX_DOC) throw new Fail(413, 'tooBig')
      return transaction(() => {
        const share = getShare.get(token, now())
        const key = `match:${share?.match_id}`
        const doc = share && getFullDoc.get(share.user_id, key)
        if (!doc?.body) throw new Fail(404, 'gone')
        const owner = guest() === share!.user_id
        const about = { id: share!.match_id, owner }
        const current = () => ({ ...about, saved: false, rev: doc.rev, at: doc.at, body: doc.rev === body.rev ? null : JSON.parse(doc.body!) })
        if (!text) return current()
        if (!sameMatch(doc.body, body.body)) throw new Fail(400, 'badRequest')
        // Une partie terminée n'est plus modifiable que par son propriétaire.
        if (doc.rev !== body.rev || (!owner && JSON.parse(doc.body).doc.status === 'finished')) return current()
        const rev = (db.prepare('SELECT rev FROM users WHERE id = ?').get(share!.user_id)!.rev as number) + 1
        const at = Math.max(now(), doc.at + 1)
        putDoc.run(share!.user_id, key, at, rev, text)
        setRev.run(rev, share!.user_id)
        putShare.run(token, share!.user_id, share!.match_id, now() + SHARE_MS)
        if (usedBytes.get(share!.user_id)!.n > MAX_USER_BYTES) throw new Fail(413, 'quota')
        return { ...about, saved: true, rev, at, body: null }
      })
    },
  }

  function googleStart(url: URL, ip: string) {
    if (!google || !config.googleId) throw new Fail(404, 'googleDisabled')
    limit(`google:${ip}`, 30, 15 * MIN)
    const back = str(url.searchParams.get('return'), 300)
    const challenge = str(url.searchParams.get('challenge'), 43, 43)
    if (!config.returnUrls.includes(back)) throw new Fail(400, 'badReturn')
    const state = randomToken()
    putOauth.run(sha(state), challenge, back, null, now() + 10 * MIN)
    return googleAuthUrl(config.googleId, `${config.publicUrl}/api/google/callback`, state)
  }
  async function googleCallback(url: URL) {
    const row = takeOauth.get(sha(url.searchParams.get('state') ?? ''))
    if (!google || !row || row.user_id || row.expires_at < now()) throw new Fail(400, 'badState')
    const code = url.searchParams.get('code')
    if (!code) return `${row.return_url}#/auth/cancelled`
    let g
    try {
      g = await google(code, `${config.publicUrl}/api/google/callback`)
    } catch (e) {
      console.error('connexion Google refusée :', (e as Error).message)
      return `${row.return_url}#/auth/cancelled`
    }
    const address = g.email.toLowerCase()
    let user = userBySub.get(g.sub)
    if (!user) {
      user = userByEmail.get(address)
      // Les deux adresses sont vérifiées : c'est la même personne.
      if (user) db.prepare('UPDATE users SET google_sub = ? WHERE id = ?').run(g.sub, user.id)
      else {
        const id = randomUUID()
        insertUser.run(id, address, null, g.sub, now())
        user = userBySub.get(g.sub)!
      }
    }
    const ticket = randomToken()
    putOauth.run(sha(ticket), row.challenge, row.return_url, user.id, now() + 2 * MIN)
    return `${row.return_url}#/auth/${ticket}`
  }

  async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    if (req.method !== 'POST') return {}
    const parts: Buffer[] = []
    let size = 0
    for await (const p of req) {
      size += p.length
      if (size > MAX_BODY) throw new Fail(413, 'tooBig')
      parts.push(p)
    }
    if (!size) return {}
    try {
      const v = JSON.parse(Buffer.concat(parts).toString())
      if (typeof v === 'object' && v && !Array.isArray(v)) return v
    } catch {}
    throw new Fail(400, 'badRequest')
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x')
    const forwarded = config.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1)?.trim() : ''
    const ip = forwarded || req.socket.remoteAddress || ''
    const origin = req.headers.origin
    res.setHeader('Vary', 'Origin')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (origin && config.origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE')
      res.setHeader('Access-Control-Max-Age', '86400')
    }
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    const redirect = (to: string) => res.writeHead(302, { Location: to }).end()
    if (req.method === 'GET' && url.pathname === '/api/google/start') return redirect(googleStart(url, ip))
    if (req.method === 'GET' && url.pathname === '/api/google/callback') return redirect(await googleCallback(url))
    const route = routes[`${req.method} ${url.pathname}`]
    if (!route) throw new Fail(404, 'notFound')
    const user = () => {
      const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
      const s = token && getSession.get(sha(token), now())
      if (!s) throw new Fail(401, 'signedOut')
      if (s.expires_at < now() + SESSION_MS - 7 * DAY) db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(now() + SESSION_MS, s.token)
      return s
    }
    /** Compte de l'appelant s'il en a un : une partie partagée s'ouvre aussi sans compte. */
    const guest = () => { try { return user().id } catch { return null } }
    const out = await route({ body: await readBody(req), ip, url, user, guest })
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out))
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(e => {
      const fail = e instanceof Fail ? e : new Fail(500, 'server')
      if (fail.status === 500) console.error(e)
      if (res.headersSent) return res.destroy()
      res.writeHead(fail.status, { 'Content-Type': 'application/json', ...(fail.status === 413 && { Connection: 'close' }) }).end(JSON.stringify({ error: fail.code }))
    })
  })
  server.requestTimeout = 30_000
  server.on('close', () => clearInterval(cleaner))
  return server
}
