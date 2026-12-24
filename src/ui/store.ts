import { useSyncExternalStore } from 'react'
import { ACCOUNTS, api, ApiError, type Session } from '../account/api'
import { matchKey, merge, nextBatch, playerKey, stamp, type SyncRecord, type SyncReply } from '../account/sync'
import { applyAction, createMatch, finishMatch, undo } from '../core/engine'
import type { EntryAction, Locale, Match, Player, Reason } from '../core/types'
import { moduleOf } from '../modules/registry'
import { NATIVE, shareNativeFile } from '../platform'
import { exportBackup } from '../storage/backup'
import { Storage, type Account, type Loaded } from '../storage/db'
import type { BackupData } from '../storage/schema'
import type { MessageKey } from '../i18n/messages'

interface State extends Omit<Loaded, 'sync'> {
  /** Fiches pas encore enregistrées sur le compte. */
  pending: number
  syncing: boolean
  phase: 'loading' | 'ready' | 'failed'
  toast: MessageKey | null
}

let state: State = {
  phase: 'loading', toast: null, pending: 0, syncing: false, matches: [], players: [], settings: { locale: 'fr' }, meta: { initializedAt: null, lastExportAt: null, account: null },
}
let records = new Map<string, SyncRecord>()
const countPending = () => [...records.values()].filter(r => r.dirty).length
let storage: Storage
const listeners = new Set<() => void>()
const update = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const useStore = () => useSyncExternalStore(subscribe, () => state)

let toastTimer = 0
export function toast(key: MessageKey) {
  clearTimeout(toastTimer)
  update({ toast: key })
  toastTimer = window.setTimeout(() => update({ toast: null }), 4500)
}
const persist = (job: Promise<unknown>) => void job.catch(() => toast('storageFailed'))

export async function init() {
  try {
    storage = await Storage.open()
    const { sync, ...data } = await storage.load()
    records = new Map(sync.map(r => [r.key, r]))
    update({ ...data, pending: countPending(), phase: 'ready' })
    startSync()
  } catch {
    update({ phase: 'failed' })
  }
}

/** Marque des fiches à envoyer. Sans compte, rien à suivre : tout sera marqué à la connexion. */
function touch(keys: string[]): SyncRecord[] {
  if (!state.meta.account) return []
  const now = Date.now()
  const marked = keys.map(k => stamp(k, records, now))
  marked.forEach(r => records.set(r.key, r))
  update({ pending: countPending() })
  scheduleSync(1500)
  return marked
}

function putMatch(match: Match, newPlayers: Player[] = []) {
  update({ matches: [...state.matches.filter(m => m.id !== match.id), match], players: [...state.players, ...newPlayers] })
  persist(storage.write({ matches: [match], players: newPlayers, sync: touch([matchKey(match.id), ...newPlayers.map(p => playerKey(p.id))]) }))
}
const find = (id: string) => state.matches.find(m => m.id === id)

export function markInitialized() {
  const now = Date.now()
  update({ meta: { ...state.meta, initializedAt: now } })
  persist(storage.setMeta('initializedAt', now))
  void navigator.storage?.persist?.().catch(() => {})
}

/** Un nom déjà connu, à la casse près, désigne toujours le même joueur. */
export function startMatch(gameId: string, names: string[]): string {
  const now = Date.now()
  const created: Player[] = []
  const seated = names.map(name => {
    const known = state.players.find(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    if (known) return known
    const p = { id: crypto.randomUUID(), name, createdAt: now, archived: false }
    created.push(p)
    return p
  })
  const match = createMatch(moduleOf({ gameId }), seated, crypto.randomUUID(), now)
  putMatch(match, created)
  return match.id
}

export function act(id: string, action: EntryAction): Reason | null {
  const match = find(id)
  if (!match) return 'unknownCell'
  const done = applyAction(moduleOf(match), match, action, Date.now())
  if (!done.ok) return done.reason
  if (state.toast) update({ toast: null })
  if (done.match !== match) putMatch(done.match)
  return null
}
export function undoLast(id: string) {
  const match = find(id)
  if (match?.journal.length) putMatch(undo(moduleOf(match), match, Date.now()))
}
export function finish(id: string, title: string) {
  const match = find(id)
  if (match) putMatch(finishMatch(moduleOf(match), match, title, Date.now()))
}
export function removeMatch(id: string) {
  update({ matches: state.matches.filter(m => m.id !== id) })
  persist(storage.write({ removed: [matchKey(id)], sync: touch([matchKey(id)]) }))
}
export function setLocale(locale: Locale) {
  update({ settings: { locale } })
  persist(storage.setMeta('settings', { locale }))
}

export async function saveBackup() {
  const now = Date.now()
  const d = new Date(now)
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  const name = `last-one-${day}.json`, text = exportBackup(state, now)
  if (NATIVE) {
    try {
      await shareNativeFile(name, text)
    } catch {
      return
    }
    return exportDone(now)
  }
  const file = new File([text], name, { type: 'application/json' })
  // Sur mobile, la feuille de partage permet de choisir « Fichiers », Drive, etc.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      download(file)
    }
  } else download(file)
  exportDone(now)
}
function exportDone(now: number) {
  update({ meta: { ...state.meta, lastExportAt: now } })
  persist(storage.setMeta('lastExportAt', now))
  toast('exported')
}
function download(file: File) {
  const url = URL.createObjectURL(file)
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function restore({ exportedAt, ...data }: BackupData & { exportedAt: number }) {
  const now = Date.now()
  try {
    // Tout ce qui disparaît ou arrive doit aussi l'être sur le compte.
    const keys = new Set([...state.matches, ...data.matches].map(m => matchKey(m.id)).concat([...state.players, ...data.players].map(p => playerKey(p.id))))
    const marked = state.meta.account ? [...keys].map(k => stamp(k, records, now)) : []
    await storage.replaceAll(data, exportedAt, now, marked)
    marked.forEach(r => records.set(r.key, r))
  } catch {
    return toast('storageFailed')
  }
  update({ ...data, pending: countPending(), meta: { ...state.meta, initializedAt: now, lastExportAt: exportedAt } })
  scheduleSync(0)
  toast('imported')
}

// ---- compte et synchronisation

const setAccount = (account: Account) => update({ meta: { ...state.meta, account } })
let syncTimer = 0
let running: Promise<boolean> | null = null

function scheduleSync(delay: number) {
  clearTimeout(syncTimer)
  if (state.meta.account && !state.meta.account.expired) syncTimer = window.setTimeout(() => void syncNow(), delay)
}
function startSync() {
  if (!ACCOUNTS) return
  scheduleSync(0)
  addEventListener('online', () => scheduleSync(0))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && scheduleSync(0))
}

/** Vrai si tout est enregistré sur le compte. */
export function syncNow(): Promise<boolean> {
  running ??= runSync().finally(() => {
    running = null
    update({ syncing: false })
  })
  return running
}

async function runSync(): Promise<boolean> {
  const id = state.meta.account?.id
  if (!ACCOUNTS || !id || state.meta.account?.expired) return false
  update({ syncing: true })
  // Une nouvelle version sait peut-être lire des fiches ignorées jusque-là : on relit tout.
  if (state.meta.account!.app !== __APP_VERSION__) setAccount({ ...state.meta.account!, rev: 0, app: __APP_VERSION__ })
  try {
    for (;;) {
      const account = state.meta.account!
      const sent = nextBatch(records.values(), state)
      const reply = await api<SyncReply>('POST', '/api/sync', { since: account.rev, changes: sent }, account.token)
      // Déconnexion pendant l'envoi : la réponse ne concerne plus cet appareil.
      if (state.meta.account?.id !== id) return false
      if (reply.reset) {
        const all = [...state.matches.map(m => matchKey(m.id)), ...state.players.map(p => playerKey(p.id))]
        const marked = all.map(k => stamp(k, records, Date.now()))
        marked.forEach(r => records.set(r.key, r))
        const next = { ...account, rev: 0 }
        setAccount(next)
        await storage.write({ sync: marked, account: next })
        continue
      }
      const got = merge(reply.changes, records)
      const fresh = new Set(got.records.map(r => r.key))
      // Envoyé et inchangé depuis : c'est enregistré, même si la réponse ne le répète pas.
      const settled = sent.filter(c => !fresh.has(c.key) && records.get(c.key)?.at === c.at).map(c => ({ key: c.key, at: c.at, dirty: false }))
      const marks = [...got.records, ...settled]
      marks.forEach(r => records.set(r.key, r))
      const next = { ...state.meta.account!, rev: reply.rev }
      const gone = new Set(got.removed)
      const mixed = <T extends { id: string }>(old: T[], add: T[], key: (id: string) => string) => {
        const ids = new Set(add.map(x => x.id))
        return [...old.filter(x => !ids.has(x.id) && !gone.has(key(x.id))), ...add]
      }
      update({ matches: mixed(state.matches, got.matches, matchKey), players: mixed(state.players, got.players, playerKey), pending: countPending(), meta: { ...state.meta, account: next } })
      await storage.write({ matches: got.matches, players: got.players, removed: got.removed, sync: marks, account: next })
      if (!reply.more && !countPending()) return true
    }
  } catch (e) {
    const code = e instanceof ApiError ? e.code : 'server'
    if (code === 'signedOut' && state.meta.account?.id === id) {
      const next = { ...state.meta.account, expired: true }
      setAccount(next)
      persist(storage.setMeta('account', next))
    } else {
      if (code === 'quota') toast('auth.quota')
      if (countPending()) scheduleSync(30_000)
    }
    return false
  }
}

/** Ouvre la session sur cet appareil et y rattache les parties déjà présentes. */
export async function signIn({ token, user }: Session): Promise<'ok' | 'otherAccount'> {
  const old = state.meta.account
  if (old && old.id !== user.id) {
    void api('POST', '/api/logout', {}, token).catch(() => {})
    return 'otherAccount'
  }
  const account: Account = { id: user.id, email: user.email, token, rev: old?.rev ?? 0, app: __APP_VERSION__, expired: false }
  const now = Date.now()
  const marked = old ? [] : [...state.matches.map(m => matchKey(m.id)), ...state.players.map(p => playerKey(p.id))].map(k => stamp(k, records, now))
  await storage.write({ sync: marked, account })
  marked.forEach(r => records.set(r.key, r))
  update({ pending: countPending(), meta: { ...state.meta, account } })
  if (!state.meta.initializedAt) markInitialized()
  await syncNow()
  return 'ok'
}

async function leave() {
  clearTimeout(syncTimer)
  await storage.wipe()
  records = new Map()
  update({ matches: [], players: [], pending: 0, meta: { initializedAt: null, lastExportAt: null, account: null } })
}
export async function signOut() {
  const token = state.meta.account?.token
  await leave()
  if (token) void api('POST', '/api/logout', {}, token).catch(() => {})
}
export async function deleteAccount() {
  await api('DELETE', '/api/account', undefined, state.meta.account!.token)
  await leave()
}
