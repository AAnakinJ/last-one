import { useState } from 'react'
import type { GameModule, Match } from '../core/types'
import { moduleOf } from '../modules/registry'
import { shareBase } from '../platform'
import { encodeSnapshot } from '../share/qr'
import { Confirm, Dialog, IconButton } from './bits'
import { Counter } from './Counter'
import { EntryPad, type Target } from './EntryPad'
import { Grid } from './Grid'
import { go, useI18n } from './hooks'
import { QrImage } from './QrImage'
import { act, finish, removeMatch, saveBackup, toast, undoLast } from './store'

export function Verdict({ match }: { match: Match }) {
  const { t, list } = useI18n()
  const ids = match.result?.winnerSeatIds ?? []
  const names = list(match.seats.filter(s => ids.includes(s.id)).map(s => s.name))
  return <>{ids.length === 0 ? t('noWinner') : t(ids.length > 1 ? 'winners' : 'winner', { names })}</>
}

export function MatchScreen({ match }: { match: Match }) {
  const { t, g } = useI18n()
  const mod = moduleOf(match)
  const [target, setTarget] = useState<Target | null>(null)
  const [dialog, setDialog] = useState<'finish' | 'share' | 'remove' | null>(null)
  const done = match.status === 'finished'
  const close = () => setDialog(null)

  return (
    <main className="match">
      <header className="bar">
        <IconButton name="back" label={t('back')} onClick={() => go(`/g/${mod.id}`)} />
        <h1>{match.title ?? g(mod, 'name')}</h1>
        <IconButton name="undo" label={t('undo')} disabled={!match.journal.length} onClick={() => undoLast(match.id)} />
        <IconButton name="share" label={t('share')} onClick={() => setDialog('share')} />
        <IconButton name="trash" label={t('remove')} onClick={() => setDialog('remove')} />
        {!done && <button type="button" className="btn primary finish" onClick={() => setDialog('finish')}>{t('finish')}</button>}
      </header>
      {done && <p className="verdict"><strong><Verdict match={match} /></strong><span>{t('finishedNote')}</span></p>}
      {mod.scoring === 'grid'
        ? <Grid mod={mod} match={match} onCell={(seat, column, row) => {
            const key = `${seat.id}:${column.id}:${row.id}`
            if (mod.cellStatus(match, key) === 'locked') toast('reason.forcedOrder')
            else setTarget({ seat, column, row })
          }} />
        : <Counter mod={mod} match={match} onCell={(seat, column, round) => setTarget({ seat, column, round })} />}

      {target && <EntryPad mod={mod} match={match} target={target} onClose={() => setTarget(null)} onAction={a => {
        const reason = act(match.id, a)
        if (reason) toast(`reason.${reason}`)
        else setTarget(null)
      }} />}
      {dialog === 'finish' && <FinishDialog mod={mod} match={match} onClose={close} />}
      {dialog === 'share' && <ShareDialog mod={mod} match={match} onClose={close} />}
      {dialog === 'remove' && <Confirm title={t('confirmRemove')} text={t('confirmRemoveText')} yes={t('confirmRemoveYes')} onClose={close}
        onYes={() => { go(`/g/${mod.id}`, true); removeMatch(match.id) }} />}
    </main>
  )
}

function FinishDialog({ mod, match, onClose }: { mod: GameModule; match: Match; onClose: () => void }) {
  const { t, plural, num } = useI18n()
  const [title, setTitle] = useState('')
  const required = mod.features.titleOnFinish === 'required'
  const { rows, columns } = mod.sheet(match.config, match.rulesVersion)
  const filled = Object.keys(match.entries).length
  const empty = rows === 'open' ? 0 : rows.length * columns.length * match.seats.length - filled
  const { scores } = mod.result(match)
  return (
    <Dialog title={t('finish')} onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); finish(match.id, title); onClose() }}>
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

function ShareDialog({ mod, match, onClose }: { mod: GameModule; match: Match; onClose: () => void }) {
  const { t } = useI18n()
  const [now] = useState(Date.now)
  const code = encodeSnapshot(mod, match, shareBase(), now)
  return (
    <Dialog className="share" title={t('shareTitle')} onClose={onClose}>
      {code.ok
        ? <><QrImage text={code.url} /><p>{t('shareText')}</p></>
        : <><p>{t('shareTooBig')}</p><div className="actions"><button type="button" className="btn primary" onClick={() => void saveBackup()}>{t('exportJson')}</button></div></>}
    </Dialog>
  )
}
