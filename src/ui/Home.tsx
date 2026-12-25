import { useState } from 'react'
import { leaderboard } from '../core/leaderboard'
import type { GameModule, Match } from '../core/types'
import { getModule, MODULES, moduleOf } from '../modules/registry'
import { Die, Icon, IconButton } from './bits'
import { go, useI18n } from './hooks'
import { Verdict } from './MatchScreen'
import { LocaleSwitch, RestoreButton } from './Settings'
import { markInitialized, saveBackup, startMatch, useStore } from './store'

const latest = (a: Match, b: Match) => (b.finishedAt ?? b.updatedAt) - (a.finishedAt ?? a.updatedAt)

function MatchList({ matches, showGame }: { matches: Match[]; showGame?: boolean }) {
  const { g, date, list, num } = useI18n()
  return (
    <ul className="matches">
      {matches.map(m => {
        const mod = moduleOf(m)
        const totals = mod.totals(m)
        return (
          <li key={m.id}><button type="button" onClick={() => go(`/m/${m.id}`)}>
            {showGame && <Die n={mod.emblem[0]!} />}
            <span><b>{m.title ?? (m.status === 'finished' ? <Verdict match={m} /> : list(m.seats.map(s => s.name)))}</b>
              <small>{showGame && `${g(mod, 'name')}, `}{m.status === 'finished' && m.title && <><Verdict match={m} />, </>}{date(m.finishedAt ?? m.updatedAt)}</small></span>
            <strong>{num(Math.max(...m.seats.map(s => totals[s.id]!.grandTotal)))}</strong>
          </button></li>
        )
      })}
    </ul>
  )
}

export function Welcome() {
  const { t } = useI18n()
  return (
    <main className="welcome">
      <div className="throw" aria-hidden="true"><Die n={4} /><Die n={2} /><Die n={1} /></div>
      <div className="intro">
        <h1>Last One</h1>
        <p className="lead-text">{t('welcome')}</p>
        <button type="button" className="btn primary big" onClick={markInitialized}>{t('welcomeStart')}</button>
        <div className="restore"><p>{t('welcomeText')}</p><RestoreButton /></div>
        <LocaleSwitch />
      </div>
    </main>
  )
}

export function Home() {
  const { t, g, list } = useI18n()
  const { matches, meta, joined } = useStore()
  const active = matches.filter(m => m.status === 'active').sort(latest)
  const unsaved = matches.filter(m => m.finishedAt && m.finishedAt > (meta.lastExportAt ?? 0)).length
  return (
    <main className="home">
      <header className="top">
        <h1>Last One</h1>
        <button type="button" className="btn small" onClick={() => go('/scan')}><Icon name="share" />{t('scan')}</button>
        <IconButton name="gear" label={t('settings')} onClick={() => go('/settings')} />
      </header>
      <nav className="games" aria-label={t('games')}>
        {MODULES.map(mod => (
          <a key={mod.id} href={`#/g/${mod.id}`} className="game">
            <span className={`emblem e${mod.emblem.length}`}>{mod.emblem.map((n, i) => <Die key={i} n={n} />)}</span>
            <span className="label"><b>{g(mod, 'name')}</b><small>{g(mod, 'tagline')}</small></span>
          </a>
        ))}
      </nav>
      <div className="below">
        {active.length > 0 && <section><h2>{t('resume')}</h2><MatchList matches={active} showGame /></section>}
        {joined.length > 0 && <section><h2>{t('joined')}</h2><ul className="matches">
          {joined.map(j => {
            const mod = getModule(j.gameId)
            return mod && <li key={j.token}><button type="button" onClick={() => go(`l=${j.token}`)}><Die n={mod.emblem[0]!} /><span><b>{list(j.names)}</b><small>{g(mod, 'name')}</small></span></button></li>
          })}
        </ul></section>}
        {meta.account?.expired && <div className="note"><p>{t('expired')}</p><button type="button" className="btn small" onClick={() => go('/login')}>{t('signIn')}</button></div>}
        {!meta.account && unsaved >= 5 && <div className="note"><p>{t('backupReminder', { n: unsaved })}</p><button type="button" className="btn small" onClick={() => void saveBackup()}>{t('exportJson')}</button></div>}
      </div>
    </main>
  )
}

export function GameScreen({ mod }: { mod: GameModule }) {
  const { t, g, plural } = useI18n()
  const { matches, players } = useStore()
  const mine = matches.filter(m => m.gameId === mod.id).sort(latest)
  const active = mine.filter(m => m.status === 'active')
  const past = mine.filter(m => m.status === 'finished')
  const board = mod.features.leaderboard ? leaderboard(mod.id, matches, players) : []
  return (
    <main className="page game-page">
      <header className="bar"><IconButton name="back" label={t('back')} onClick={() => go('/')} /><h1>{g(mod, 'name')}</h1>
        <button type="button" className="btn primary" onClick={() => go(`/new/${mod.id}`)}>{t('newMatch')}</button></header>
      <div className="split">
        <div>
          {mod.features.leaderboard && (
            <section><h2>{t('leaderboard')}</h2>
              {board.length === 0 ? <p>{t('leaderboardEmpty')}</p> : (
                <ol className="podium">
                  {board.map(r => <li key={r.playerId} className={r.wins > 0 && r.wins === board[0]!.wins ? 'lead' : ''}>
                    <strong>{r.wins}</strong><span><b>{r.name}</b><small>{plural('wins', r.wins)}, {plural('played', r.played)}</small></span></li>)}
                </ol>
              )}
            </section>
          )}
          {!mod.features.leaderboard && <span className={`emblem hero e${mod.emblem.length}`}>{mod.emblem.map((n, i) => <Die key={i} n={n} />)}</span>}
        </div>
        <div>
          {active.length > 0 && <section><h2>{t('resume')}</h2><MatchList matches={active} /></section>}
          {past.length > 0 && <section><h2>{t('history')}</h2><MatchList matches={past} /></section>}
        </div>
      </div>
    </main>
  )
}

export function NewMatch({ mod }: { mod: GameModule }) {
  const { t, g } = useI18n()
  const { players, matches } = useStore()
  // Par défaut, la même tablée que la dernière partie de ce jeu.
  const [names, setNames] = useState<string[]>(() => matches.filter(m => m.gameId === mod.id).sort(latest)[0]?.seats.map(s => s.name) ?? [])
  const [draft, setDraft] = useState('')
  const seated = (n: string) => names.some(x => x.toLocaleLowerCase() === n.toLocaleLowerCase())
  const full = names.length >= mod.players.max
  const clean = draft.trim()
  const add = (name: string) => { if (name && !seated(name) && !full) { setNames([...names, name]); setDraft('') } }
  // Un nom tapé mais pas encore ajouté compte aussi.
  const final = clean && !seated(clean) && !full ? [...names, clean] : names
  return (
    <main className="page">
      <header className="bar"><IconButton name="back" label={t('back')} onClick={() => go(`/g/${mod.id}`)} /><h1>{g(mod, 'name')}</h1></header>
      <h2>{t('players')}</h2>
      <p>{t('playersHint', mod.players)}</p>
      <ol className="seating">
        {names.map((n, i) => <li key={n}><Die n={(i % 6) + 1} /><b>{n}</b><IconButton name="close" label={t('removePlayer', { name: n })} onClick={() => setNames(names.filter(x => x !== n))} /></li>)}
      </ol>
      {!full && (
        <form className="adder" onSubmit={e => { e.preventDefault(); add(clean) }}>
          <input aria-label={t('playerName')} placeholder={t('playerName')} value={draft} maxLength={24} autoComplete="off" enterKeyHint="done" onChange={e => setDraft(e.target.value)} />
          <button className="btn" disabled={!clean || seated(clean)}>{t('addPlayer')}</button>
        </form>
      )}
      {clean && seated(clean) && <p className="hint">{t('nameTaken', { name: clean })}</p>}
      {!full && players.some(p => !seated(p.name)) && (
        <section><h2>{t('knownPlayers')}</h2><div className="chips">
          {players.filter(p => !seated(p.name)).sort((a, b) => a.name.localeCompare(b.name)).map(p => <button key={p.id} type="button" onClick={() => add(p.name)}>{p.name}</button>)}
        </div></section>
      )}
      <button type="button" className="btn primary big" disabled={final.length < mod.players.min} onClick={() => go(`/m/${startMatch(mod.id, final)}`, true)}>{t('start')}</button>
    </main>
  )
}
