import { useSyncExternalStore } from 'react'
import { ACCOUNTS, api, ApiError, type ApiCode, type Session } from '../account/api'
import type { LiveView } from '../account/live'
import { readShared, rememberJoined, writeShared, type Joined } from '../account/shared'
import { matchKey, merge, nextBatch, playerKey, stamp, type SyncRecord, type SyncReply } from '../account/sync'
import { applyAction, createMatch, finishMatch, undo } from '../core/engine'
import type { EntryAction, Locale, Match, Player, Reason } from '../core/types'
import { moduleOf } from '../modules/registry'
import { NATIVE, shareNativeFile } from '../platform'
import { rebuildJournal, seatPlayers, snapshotId } from '../share/adopt'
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
  /** Mes parties partagées en direct : identifiant de partie, jeton. */
  shares: Record<string, string>
  /** Parties des autres, ouvertes par QR code. */
  joined: Joined[]
}

let state: State = {
  phase: 'loading', toast: null, shares: readShared().mine, joined: readShared().joined, pending: 0, syncing: false, matches: [], players: [], settings: { locale: 'fr' }, meta: { initializedAt: null, lastExportAt: null, account: null },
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
let writing = 0
const persist = (job: Promise<unknown>) => {
  writing++
  void job.catch(() => toast('storageFailed')).finally(() => writing--)
}
/** Vrai si rien n'est en cours d'écriture : la page peut être rechargée. */
export const settled = () => writing === 0 && !state.syncing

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
  const { seated, created } = seatPlayers(names, state.players, now, () => crypto.randomUUID())
  const match = createMatch(moduleOf({ gameId }), seated, crypto.randomUUID(), now)
  putMatch(match, created)
  return match.id
}

/** Copie dans mes parties une partie terminée partagée par quelqu'un d'autre ; `token` : null pour un QR code hors ligne. Rend son identifiant. */
export async function adopt(source: Match, token: string | null): Promise<string> {
  const now = Date.now()
  // Même identifiant que l'originale : on ne l'ajoute jamais deux fois.
  const id = token ? source.id : await snapshotId(source)
  if (state.joined.some(j => j.token === token)) setJoined(state.joined.filter(j => j.token !== token))
  if (find(id)) return id
  const { seated, created } = seatPlayers(source.seats.map(s => s.name), state.players, now, () => crypto.randomUUID())
  const full = token ? source : rebuildJournal(source, source.createdAt)
  putMatch({ ...full, id, updatedAt: now, seats: full.seats.map((s, i) => ({ ...s, playerId: seated[i]!.id })) }, created)
  if (!state.meta.initializedAt) markInitialized()
  return id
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
  setShares(others(id))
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

// ---- partage en direct

export const sessionToken = () => (state.meta.account && !state.meta.account.expired ? state.meta.account.token : undefined)
const others = (matchId: string) => Object.fromEntries(Object.entries(state.shares).filter(([id]) => id !== matchId))
let shareEdits = 0
function setShares(shares: Record<string, string>) {
  shareEdits++
  if (JSON.stringify(shares) === JSON.stringify(state.shares)) return
  update({ shares })
  writeShared({ mine: shares })
}
function setJoined(joined: Joined[]) {
  update({ joined })
  writeShared({ joined })
}

/** Ouvre la partie en direct. Rend la raison d'un échec : le QR code reste alors une photo. */
export async function share(matchId: string): Promise<ApiCode | null> {
  // Seule cette partie doit être sur le serveur : une autre fiche en attente ne bloque pas le partage.
  const waiting = () => records.get(matchKey(matchId))?.dirty !== false
  let why: ApiCode = 'offline'
  // Deux essais : au réveil du téléphone, la première requête échoue souvent.
  for (let i = 0; i < 2; i++) {
    if (waiting()) await syncNow()
    const session = sessionToken()
    if (!session) return 'signedOut'
    if (waiting()) { why = syncError ?? 'offline'; continue }
    try {
      const { token } = await api<{ token: string }>('POST', '/api/share', { matchId }, session)
      setShares({ ...state.shares, [matchId]: token })
      return null
    } catch (e) {
      why = e instanceof ApiError ? e.code : 'server'
      if (why === 'signedOut') { expire(); return why }
      // Le serveur ne connaît pas cette partie : on la lui renvoie.
      if (why === 'gone') touch([matchKey(matchId)])
    }
  }
  return why
}
export async function unshare(matchId: string): Promise<boolean> {
  try {
    await api('POST', '/api/unshare', { matchId }, sessionToken())
  } catch {
    toast('auth.offline')
    return false
  }
  setShares(others(matchId))
  // La version de cet appareil redevient la seule à suivre.
  const match = find(matchId)
  if (match) putMatch({ ...match, updatedAt: Date.now() })
  return true
}

export const liveRefused = (reason: Reason) => toast(`reason.${reason}`)
/** Reçoit chaque changement d'une partie en direct, la mienne ou celle d'un autre. */
export function liveChanged(token: string, view: LiveView, at: number | null) {
  const mine = Object.entries(state.shares).find(([, t]) => t === token)?.[0]
  if (!mine) {
    if (view.status === 'gone') setJoined(state.joined.filter(j => j.token !== token))
    else if (view.match && view.status === 'live' && !view.owner && !find(view.match.id) && !state.joined.some(j => j.token === token)) setJoined(rememberJoined(state.joined, token, view.match, Date.now()))
    return
  }
  if (state.phase !== 'ready') return
  const old = find(mine)
  if (view.status === 'gone') {
    setShares(others(mine))
    if (old && view.match && view.match.journal !== old.journal && JSON.stringify(view.match) !== JSON.stringify(old)) putMatch(view.match)
    return void scheduleSync(0)
  }
  // Partie supprimée ici, ou rien de neuf.
  if (!old || !view.match || JSON.stringify(old) === JSON.stringify(view.match)) return
  update({ matches: [...state.matches.filter(m => m.id !== mine), view.match] })
  // Le serveur l'a déjà : rien à renvoyer par la synchronisation.
  const sync = at === null ? [] : [{ key: matchKey(mine), at, dirty: false }]
  sync.forEach(r => records.set(r.key, r))
  persist(storage.write({ matches: [view.match], sync }))
}

// ---- compte et synchronisation

const setAccount = (account: Account) => update({ meta: { ...state.meta, account } })
let syncTimer = 0
let running: Promise<boolean> | null = null
/** Raison du dernier échec, ou null si la dernière synchronisation a réussi. */
let syncError: ApiCode | null = null
/** Appli affichée : les changements faits sur un autre appareil arrivent sans rien toucher. */
const EVERY = 5000
const RETRY = 15_000
const visible = () => document.visibilityState === 'visible'

function expire() {
  if (!state.meta.account || state.meta.account.expired) return
  const next = { ...state.meta.account, expired: true }
  setAccount(next)
  persist(storage.setMeta('account', next))
}

function scheduleSync(delay: number) {
  clearTimeout(syncTimer)
  if (state.meta.account && !state.meta.account.expired) syncTimer = window.setTimeout(() => void syncNow(), delay)
}
function startSync() {
  if (!ACCOUNTS) return
  scheduleSync(0)
  addEventListener('online', () => scheduleSync(0))
  document.addEventListener('visibilitychange', () => visible() && scheduleSync(0))
  addEventListener('pageshow', () => scheduleSync(0))
}

/** Vrai si tout est enregistré sur le compte. */
export function syncNow(): Promise<boolean> {
  running ??= runSync().finally(() => {
    running = null
    if (state.syncing) update({ syncing: false })
    if (visible()) scheduleSync(syncError ? RETRY : EVERY)
    else if (countPending()) scheduleSync(30_000)
  })
  return running
}

async function runSync(): Promise<boolean> {
  const id = state.meta.account?.id
  if (!ACCOUNTS || !id || state.meta.account?.expired) return false
  // Une nouvelle version sait peut-être lire des fiches ignorées jusque-là : on relit tout.
  const reread = state.meta.account!.app !== __APP_VERSION__
  if (reread) setAccount({ ...state.meta.account!, rev: 0, app: __APP_VERSION__ })
  // La relève régulière reste invisible.
  if (countPending()) update({ syncing: true })
  try {
    for (;;) {
      const account = state.meta.account!
      const sent = nextBatch(records.values(), state)
      const edits = shareEdits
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
      // Un partage lancé ou arrêté pendant l'envoi est plus récent que cette réponse.
      if (reply.shares && edits === shareEdits) setShares(Object.fromEntries(reply.shares.map(s => [s.matchId, s.token])))
      if (!reread && !sent.length && !reply.changes.length && reply.rev === account.rev && !countPending()) {
        syncError = null
        return true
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
      if (!reply.more && !countPending()) {
        syncError = null
        return true
      }
    }
  } catch (e) {
    const again = syncError
    syncError = e instanceof ApiError ? e.code : 'server'
    if (syncError === 'signedOut' && state.meta.account?.id === id) expire()
    if (syncError === 'quota' && again !== 'quota') toast('auth.quota')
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
  writeShared({ mine: {}, joined: [], pending: {} })
  update({ matches: [], players: [], pending: 0, shares: {}, joined: [], meta: { initializedAt: null, lastExportAt: null, account: null } })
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
