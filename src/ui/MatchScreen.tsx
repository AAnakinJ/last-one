import { useEffect, useState } from 'react'
import { ACCOUNTS, type ApiCode } from '../account/api'
import { liveUrl, type LiveGame, type LiveView } from '../account/live'
import { returnHere } from '../account/shared'
import type { EntryAction, GameModule, Match, Reason } from '../core/types'
import { moduleOf } from '../modules/registry'
import { shareBase } from '../platform'
import { encodeSnapshot } from '../share/qr'
import { Confirm, Dialog, IconButton } from './bits'
import { Counter } from './Counter'
import { EntryPad, type Target } from './EntryPad'
import { Grid } from './Grid'
import { go, useI18n } from './hooks'
import { QrImage } from './QrImage'
import { useLive } from './live'
import { act, adopt, finish, removeMatch, saveBackup, share, toast, undoLast, unshare, useStore } from './store'

export function Verdict({ match }: { match: Match }) {
  const { t, list } = useI18n()
  const ids = match.result?.winnerSeatIds ?? []
  const names = list(match.seats.filter(s => ids.includes(s.id)).map(s => s.name))
  return <>{ids.length === 0 ? t('noWinner') : t(ids.length > 1 ? 'winners' : 'winner', { names })}</>
}

interface Ops {
  act: (a: EntryAction) => Reason | null
  undo: () => void
  finish: (title: string) => void
}
const liveOps = (game: LiveGame): Ops => ({
  act: a => game.act(a),
  undo: () => {
    const last = game.view.match?.journal.at(-1)
    if (last) game.act({ type: 'undo', key: last.key, at: last.at })
  },
  finish: title => void game.act({ type: 'finish', title }),
})

/** Une partie de cet appareil, en direct si elle est partagée. */
export function MatchScreen({ match }: { match: Match }) {
  const token = useStore().shares[match.id] ?? null
  const { game, view } = useLive(token, match)
  const ops = game ? liveOps(game) : { act: (a: EntryAction) => act(match.id, a), undo: () => undoLast(match.id), finish: (title: string) => finish(match.id, title) }
  return <MatchView match={view?.match ?? match} ops={ops} live={view} token={token} mine />
}

/** La partie d'un autre, ouverte par QR code, avec ou sans compte. */
export function LiveScreen({ token }: { token: string }) {
  const { t } = useI18n()
  const { matches } = useStore()
  const { game, view } = useLive(token)
  const { match, status, owner } = view!
  const own = owner && match && matches.some(m => m.id === match.id) ? match.id : null
  useEffect(() => { if (own) go(`/m/${own}`, true) }, [own])
  if (own) return null
  if (match && status !== 'gone') return <MatchView match={match} ops={liveOps(game!)} live={view} token={token} mine={false} />
  const text = { loading: t('connecting'), live: t('connecting'), offline: t('auth.offline'), gone: t('auth.gone'), unreadable: t('import.tooNew') }[status]
  return (
    <main className="page"><p className="note" role="status">{text}</p>
      {status !== 'loading' && <button type="button" className="btn primary" onClick={() => go('/', true)}>{t('openHome')}</button>}
    </main>
  )
}

/** Ajoute à mes parties une partie terminée ; sans compte, propose d'abord de se connecter. */
export function AddToMine({ match, token }: { match: Match; token: string | null }) {
  const { t } = useI18n()
  const { meta, phase, matches } = useStore()
  const [busy, setBusy] = useState(false)
  const needAccount = ACCOUNTS && !meta.account
  const known = token !== null && matches.some(m => m.id === match.id)
  const add = async () => {
    if (needAccount) { returnHere(); return go('/login') }
    setBusy(true)
    try {
      const id = await adopt(match, token)
      if (!known) toast('added')
      go(`/m/${id}`)
    } catch {
      toast('import.incoherent')
      setBusy(false)
    }
  }
  return (
    <div className="adopt">
      {needAccount && <p>{t('addNeedsAccount')}</p>}
      <button type="button" className="btn primary big" disabled={busy || phase !== 'ready'} onClick={() => void add()}>{t(known ? 'openMine' : 'addToMine')}</button>
    </div>
  )
}

function LiveBar({ view, done }: { view: LiveView; done: boolean }) {
  const { t, plural } = useI18n()
  const off = view.status === 'offline' || view.status === 'unreadable'
  const text = view.status === 'unreadable' ? t('import.tooNew')
    : off ? (view.pending ? plural('livePending', view.pending) : t('liveOffline'))
    : view.status === 'loading' ? t('connecting') : t(done ? 'liveWatch' : 'liveOn')
  return <p className={`live-bar ${off ? 'off' : ''}`} role="status"><i aria-hidden="true" />{text}</p>
}

function MatchView({ match, ops, live, token, mine }: { match: Match; ops: Ops; live: LiveView | null; token: string | null; mine: boolean }) {
  const { t, g } = useI18n()
  const mod = moduleOf(match)
  const [target, setTarget] = useState<Target | null>(null)
  const [dialog, setDialog] = useState<'finish' | 'share' | 'remove' | null>(null)
  const done = match.status === 'finished'
  // Une partie terminée n'est plus corrigeable que par son propriétaire.
  const editable = mine || !done
  const close = () => setDialog(null)

  return (
    <main className="match">
      <header className="bar">
        <IconButton name="back" label={t('back')} onClick={() => go(mine ? `/g/${mod.id}` : '/')} />
        <h1>{match.title ?? g(mod, 'name')}</h1>
        <IconButton name="undo" label={t('undo')} disabled={!editable || !match.journal.length} onClick={ops.undo} />
        <IconButton name="share" label={t('share')} onClick={() => setDialog('share')} />
        {mine && <IconButton name="trash" label={t('remove')} onClick={() => setDialog('remove')} />}
        {!done && <button type="button" className="btn primary finish" onClick={() => setDialog('finish')}>{t('finish')}</button>}
      </header>
      {done && <p className="verdict"><strong><Verdict match={match} /></strong>{mine && <span>{t('finishedNote')}</span>}</p>}
      {live && live.status !== 'gone' && <LiveBar view={live} done={done} />}
      {mod.scoring === 'grid'
        ? <Grid mod={mod} match={match} onCell={!editable ? undefined : (seat, column, row) => {
            const key = `${seat.id}:${column.id}:${row.id}`
            if (mod.cellStatus(match, key) === 'locked') toast('reason.forcedOrder')
            else setTarget({ seat, column, row })
          }} />
        : <Counter mod={mod} match={match} onCell={!editable ? undefined : (seat, column, round) => setTarget({ seat, column, round })} />}

      {done && !mine && <AddToMine match={match} token={token} />}
      {editable && target && <EntryPad mod={mod} match={match} target={target} onClose={() => setTarget(null)} onAction={a => {
        const reason = ops.act(a)
        if (reason) toast(`reason.${reason}`)
        else setTarget(null)
      }} />}
      {dialog === 'finish' && !done && <FinishDialog mod={mod} match={match} onFinish={ops.finish} onClose={close} />}
      {dialog === 'share' && <ShareDialog mod={mod} match={match} token={token} mine={mine} onClose={close} />}
      {dialog === 'remove' && <Confirm title={t('confirmRemove')} text={t('confirmRemoveText')} yes={t('confirmRemoveYes')} onClose={close}
        onYes={() => { go(`/g/${mod.id}`, true); removeMatch(match.id) }} />}
    </main>
  )
}

function FinishDialog({ mod, match, onFinish, onClose }: { mod: GameModule; match: Match; onFinish: (title: string) => void; onClose: () => void }) {
  const { t, plural, num } = useI18n()
  const [title, setTitle] = useState('')
  const required = mod.features.titleOnFinish === 'required'
  const { rows, columns } = mod.sheet(match.config, match.rulesVersion)
  const filled = Object.keys(match.entries).length
  const empty = rows === 'open' ? 0 : rows.length * columns.length * match.seats.length - filled
  const { scores } = mod.result(match)
  return (
    <Dialog title={t('finish')} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); onFinish(title); onClose() }}>
        <ol className="ranking">
          {scores.map(s => <li key={s.seatId} className={s.rank === 1 && filled ? 'lead' : ''}><span>{s.rank}</span><b>{match.seats.find(x => x.id === s.seatId)!.name}</b><strong>{num(s.total)}</strong></li>)}
        </ol>
        {filled === 0 ? <p className="hint">{t('noPoints')}</p> : empty > 0 && <p className="hint">{plural('emptyCells', empty)}</p>}
        <label className="field"><span>{t(required ? 'matchName' : 'matchNameOptional')}</span>
          <input value={title} maxLength={60} placeholder={t('matchNamePlaceholder')} onChange={e => setTitle(e.target.value)} />
        </label>
        <div className="actions"><button className="btn primary" disabled={required && !title.trim()}>{t('confirmFinish')}</button></div>
      </form>
    </Dialog>
  )
}

function ShareDialog({ mod, match, token, mine, onClose }: { mod: GameModule; match: Match; token: string | null; mine: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const { meta } = useStore()
  const [now] = useState(Date.now)
  const canLive = mine && ACCOUNTS && meta.account !== null
  const [trying, setTrying] = useState(canLive && !token)
  const [stopping, setStopping] = useState(false)
  const [why, setWhy] = useState<ApiCode | null>(null)
  const attempt = () => {
    setTrying(true)
    void share(match.id).then(setWhy).catch(() => setWhy('server')).finally(() => setTrying(false))
  }
  useEffect(() => { if (trying) attempt() }, [])
  const done = match.status === 'finished'
  if (trying && !token) return <Dialog className="share" title={t('shareTitle')} onClose={onClose}><p role="status">{t('connecting')}</p></Dialog>
  if (token) return (
    <Dialog className="share" title={t('shareTitle')} onClose={onClose}>
      <QrImage text={liveUrl(shareBase(), token)} />
      <p>{t(done ? 'shareDone' : 'shareLive')}</p>
      {mine && <div className="actions"><button type="button" className="btn quiet" disabled={stopping} onClick={() => {
        setStopping(true)
        void unshare(match.id).then(ok => { if (ok) { toast('shareStopped'); onClose() } else setStopping(false) })
      }}>{t('shareStop')}</button></div>}
    </Dialog>
  )
  const code = encodeSnapshot(mod, match, shareBase(), now)
  return (
    <Dialog className="share" title={t('shareTitle')} onClose={onClose}>
      {code.ok
        ? <><QrImage text={code.url} />{why && <p role="alert"><strong>{t('shareNoLive')}</strong> {t(`auth.${why}`)}</p>}<p>{t(done ? 'shareDone' : 'shareText')}</p>
          {why && <div className="actions">{why === 'signedOut'
            ? <button type="button" className="btn primary" onClick={() => { returnHere(); go('/login') }}>{t('signIn')}</button>
            : <button type="button" className="btn primary" onClick={attempt}>{t('retry')}</button>}</div>}</>
        : <><p>{t('shareTooBig')}</p><div className="actions"><button type="button" className="btn primary" onClick={() => void saveBackup()}>{t('exportJson')}</button></div></>}
    </Dialog>
  )
}
