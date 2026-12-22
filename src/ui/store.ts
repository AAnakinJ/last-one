import { useSyncExternalStore } from 'react'
import { applyAction, createMatch, finishMatch, undo } from '../core/engine'
import type { EntryAction, Locale, Match, Player, Reason } from '../core/types'
import { moduleOf } from '../modules/registry'
import { exportBackup } from '../storage/backup'
import { Storage, type Loaded } from '../storage/db'
import type { BackupData } from '../storage/schema'
import type { MessageKey } from '../i18n/messages'

interface State extends Loaded {
  phase: 'loading' | 'ready' | 'failed'
  toast: MessageKey | null
}

let state: State = {
  phase: 'loading', toast: null, matches: [], players: [], settings: { locale: 'fr' }, meta: { initializedAt: null, lastExportAt: null },
}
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
    update({ ...(await storage.load()), phase: 'ready' })
  } catch {
    update({ phase: 'failed' })
  }
}

function putMatch(match: Match, newPlayers: Player[] = []) {
  update({ matches: [...state.matches.filter(m => m.id !== match.id), match], players: [...state.players, ...newPlayers] })
  persist(storage.saveMatch(match, newPlayers))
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
  persist(storage.deleteMatch(id))
}
export function setLocale(locale: Locale) {
  update({ settings: { locale } })
  persist(storage.setMeta('settings', { locale }))
}

export async function saveBackup() {
  const now = Date.now()
  const d = new Date(now)
  const stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  const file = new File([exportBackup(state, now)], `last-one-${stamp}.json`, { type: 'application/json' })
  // Sur mobile, la feuille de partage permet de choisir « Fichiers », Drive, etc.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      download(file)
    }
  } else download(file)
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
    await storage.replaceAll(data, exportedAt, now)
  } catch {
    return toast('storageFailed')
  }
  update({ ...data, meta: { initializedAt: now, lastExportAt: exportedAt } })
  toast('imported')
}
