import { applyAction, finishMatch, undo } from '../core/engine'
import type { EntryAction, EntryKey, Match, Reason } from '../core/types'
import { moduleOf } from '../modules/registry'
import { parseMatch, SCHEMA_VERSION } from '../storage/schema'
import { api, ApiError } from './api'

export type LiveAction =
  | EntryAction
  /** Désigne la saisie à annuler : jamais celle qu'un autre vient de faire. */
  | { type: 'undo'; key: EntryKey; at: number }
  | { type: 'finish'; title: string }
export interface Pending {
  action: LiveAction
  at: number
}
export interface LiveReply {
  id: string
  owner: boolean
  saved: boolean
  rev: number
  at: number
  body: unknown
}
export type LiveStatus = 'loading' | 'live' | 'offline' | 'gone' | 'unreadable'
export interface LiveView {
  status: LiveStatus
  match: Match | null
  owner: boolean
  /** Saisies pas encore reçues par le serveur. */
  pending: number
}

const FRAGMENT = '#l='
export const liveUrl = (base: string, token: string) => base + FRAGMENT + token
export const liveToken = (text: string) => /#l=([\w-]{43})$/.exec(text)?.[1] ?? null

/** Rejoue des saisies sur l'état reçu. Celles que les règles refusent désormais sont abandonnées et signalées. */
export function replay(match: Match, pending: Pending[], owner: boolean): { match: Match; refused: Reason | null } {
  const mod = moduleOf(match)
  let refused: Reason | null = null
  for (const { action, at } of pending) {
    if (match.status === 'finished' && !owner) break
    if (action.type === 'undo') {
      const last = match.journal.at(-1)
      if (last?.key === action.key && last.at === action.at) match = undo(mod, match, at)
    } else if (action.type === 'finish') {
      if (match.status === 'active') match = finishMatch(mod, match, action.title, at)
    } else {
      const done = applyAction(mod, match, action, at)
      if (done.ok) match = done.match
      else refused = done.reason
    }
  }
  return { match, refused }
}

export interface LiveHost {
  /** Jeton de session, s'il y en a un. */
  session: () => string | undefined
  /** `at` : date de la fiche sur le serveur, ou null tant que des saisies attendent. */
  changed: (view: LiveView, at: number | null) => void
  keep: (pending: Pending[]) => void
  refused: (reason: Reason) => void
}

const EVERY = 2000
const RETRY = 5000

/** Une partie suivie en direct : relit le serveur toutes les 2 secondes et y envoie les saisies. */
export class LiveGame {
  private base: { rev: number; at: number; match: Match } | null = null
  private listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private busy = false
  private again = false
  view: LiveView

  constructor(readonly token: string, private host: LiveHost, private pending: Pending[] = [], start: Match | null = null) {
    this.view = { status: 'loading', match: start && replay(start, pending, true).match, owner: start !== null, pending: pending.length }
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l)
    this.wake()
    return () => void this.listeners.delete(l)
  }
  snapshot = () => this.view

  act(action: LiveAction): Reason | null {
    const { match, owner } = this.view
    if (!match) return 'unknownCell'
    const item = { action, at: Date.now() }
    const done = replay(match, [item], owner)
    if (done.refused) return done.refused
    if (done.match === match) return null
    this.pending = [...this.pending, item]
    this.host.keep(this.pending)
    this.show({ match: done.match })
    this.wake()
    return null
  }

  /** Relit tout de suite, ou juste après l'échange en cours. */
  wake() {
    clearTimeout(this.timer)
    if (this.busy) this.again = true
    else void this.tick()
  }

  private show(patch: Partial<LiveView>) {
    this.view = { ...this.view, ...patch, pending: this.pending.length }
    this.host.changed(this.view, this.pending.length ? null : (this.base?.at ?? null))
    this.listeners.forEach(l => l())
  }

  private async tick() {
    this.busy = true
    this.again = false
    let wait = EVERY
    try {
      while (await this.exchange());
    } catch (e) {
      wait = RETRY
      if (e instanceof ApiError && e.code === 'gone') {
        this.busy = false
        const lost = this.pending
        this.pending = []
        this.host.keep([])
        // Le propriétaire garde ses dernières saisies : le magasin les reprend.
        this.show({ status: 'gone', match: this.base && lost.length ? replay(this.base.match, lost, this.view.owner).match : this.view.match })
        return
      }
      if (!(e instanceof ApiError)) return this.stop('unreadable')
      if (this.view.status !== 'offline') this.show({ status: 'offline' })
    }
    this.busy = false
    if (this.again) return this.wake()
    // Fermée ou en arrière-plan, la partie ne tourne plus que pour envoyer ce qui reste.
    const hidden = typeof document !== 'undefined' && document.hidden
    if (this.pending.length || (this.listeners.size && !hidden)) this.timer = setTimeout(() => this.wake(), wait)
  }

  private stop(status: LiveStatus) {
    this.busy = false
    this.show({ status })
    if (this.listeners.size) this.timer = setTimeout(() => this.wake(), RETRY)
  }

  /** Vrai s'il reste quelque chose à envoyer tout de suite. */
  private async exchange(): Promise<boolean> {
    const base = this.base, sent = this.pending
    const next = base && sent.length ? replay(base.match, sent, this.view.owner) : null
    const write = next && next.match !== base!.match ? next.match : null
    const r = await api<LiveReply>('POST', '/api/live', {
      token: this.token, rev: base?.rev ?? 0, ...(write && { body: { v: SCHEMA_VERSION, doc: write } }),
    }, this.host.session())
    if (write && r.saved) this.base = { rev: r.rev, at: r.at, match: write }
    else if (r.body !== null) this.base = { rev: r.rev, at: r.at, match: parseMatch(r.body, r.id) }
    const { match } = this.base!
    // Envoyé, ou devenu sans objet : seules restent les saisies faites pendant l'échange.
    if (base && sent.length && (r.saved || (!write && r.body === null) || (match.status === 'finished' && !r.owner))) {
      this.pending = this.pending.slice(sent.length)
      this.host.keep(this.pending)
      if (next?.refused) this.host.refused(next.refused)
    }
    const shown = replay(match, this.pending, r.owner).match
    const same = this.view.status === 'live' && r.body === null && !sent.length
    if (!same) this.show({ status: 'live', match: shown, owner: r.owner })
    return this.pending.length > 0
  }
}
