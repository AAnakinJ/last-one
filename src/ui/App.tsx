import { useEffect, useMemo } from 'react'
import { ACCOUNTS } from '../account/api'
import { liveToken } from '../account/live'
import { getModule, moduleOf } from '../modules/registry'
import { decodeSnapshot } from '../share/qr'
import { ImportError } from '../storage/schema'
import { Auth, AuthLanding } from './Auth'
import { Counter } from './Counter'
import { Grid } from './Grid'
import { GameScreen, Home, NewMatch, Welcome } from './Home'
import { go, useHash, useI18n } from './hooks'
import { AddToMine, LiveScreen, MatchScreen } from './MatchScreen'
import { Scan } from './Scan'
import { Settings } from './Settings'
import { useStore } from './store'

function Snapshot({ hash }: { hash: string }) {
  const { t, g, date } = useI18n()
  const read = useMemo(() => {
    try {
      return decodeSnapshot(hash)
    } catch (e) {
      return e instanceof ImportError ? e.code : 'malformed'
    }
  }, [hash])
  if (typeof read === 'string') return <Dead text={t(`import.${read}`)} />
  const { match, takenAt } = read
  const mod = moduleOf(match)
  return (
    <main className="match">
      <header className="bar"><h1>{match.title ?? g(mod, 'name')}</h1><button type="button" className="btn small" onClick={() => go('/')}>{t('openHome')}</button></header>
      <p className="verdict"><strong>{t('snapshot')}</strong><span>{t('snapshotAt', { date: date(takenAt) })}</span></p>
      {mod.scoring === 'grid' ? <Grid mod={mod} match={match} /> : <Counter mod={mod} match={match} />}
      {match.status === 'finished' && <AddToMine match={match} token={null} />}
    </main>
  )
}

export function Dead({ text }: { text: string }) {
  const { t } = useI18n()
  return <main className="page"><p className="note">{text}</p><button type="button" className="btn primary" onClick={() => go('/', true)}>{t('openHome')}</button></main>
}

function Screen() {
  const { t } = useI18n()
  const { phase, meta, matches } = useStore()
  const hash = useHash()
  // Un tableau partagé s'ouvre même sur un téléphone qui n'a jamais lancé l'appli.
  if (hash.startsWith('#s=')) return <Snapshot hash={hash} />
  if (phase === 'loading') return null
  const live = liveToken(hash)
  if (ACCOUNTS && live) return <LiveScreen key={live} token={live} />
  if (phase === 'failed') return <main className="page"><p className="note">{t('dbFailed')}</p></main>
  const [, route, id = ''] = hash.split('/')
  if (ACCOUNTS && route === 'auth') return <AuthLanding ticket={id} />
  if (ACCOUNTS && (!meta.account || route === 'login')) return <Auth />
  if (!meta.initializedAt) return <Welcome />
  if (route === 'm') {
    const match = matches.find(m => m.id === id)
    return match ? <MatchScreen key={id} match={match} /> : <Dead text={t('notFound')} />
  }
  const mod = getModule(id)
  if (route === 'g' && mod) return <GameScreen mod={mod} />
  if (route === 'new' && mod) return <NewMatch key={id} mod={mod} />
  if (route === 'settings') return <Settings />
  if (route === 'scan') return <Scan />
  return <Home />
}

export function App() {
  const { t, locale } = useI18n()
  const { toast } = useStore()
  useEffect(() => { document.documentElement.lang = locale }, [locale])
  return <><Screen /><ToastLayer text={toast && t(toast)} /></>
}

/** popover : reste visible au-dessus d'une boîte de dialogue ouverte. */
function ToastLayer({ text }: { text: string | null }) {
  return <div role="status" className="toast-region">{text && <div key={text} className="toast" popover="manual" ref={el => { if (el && !el.matches(':popover-open')) el.showPopover?.() }}>{text}</div>}</div>
}
