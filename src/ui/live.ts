import { useMemo, useSyncExternalStore } from 'react'
import { LiveGame, type LiveView } from '../account/live'
import { keepPending, readShared } from '../account/shared'
import type { Match } from '../core/types'
import { liveChanged, liveRefused, sessionToken } from './store'

/** Une seule connexion par partie, gardée tant que l'appli est ouverte. */
const games = new Map<string, LiveGame>()

export function openLive(token: string, start: Match | null = null): LiveGame {
  let game = games.get(token)
  if (!game || game.view.status === 'gone') {
    game = new LiveGame(token, {
      session: sessionToken,
      changed: (view, at) => liveChanged(token, view, at),
      keep: list => keepPending(token, list),
      refused: liveRefused,
    }, readShared().pending[token], start)
    games.set(token, game)
  }
  return game
}

/** Au retour d'Internet ou de l'appli au premier plan, et au démarrage pour des saisies restées en attente. */
export function initLive() {
  const wake = () => { if (!document.hidden) games.forEach(g => g.view.status !== 'gone' && g.wake()) }
  addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  for (const token of Object.keys(readShared().pending)) openLive(token).wake()
}

const none = () => () => {}
export function useLive(token: string | null, start: Match | null = null): { game: LiveGame | null; view: LiveView | null } {
  // Une fois par ouverture d'écran : un partage terminé doit rester affiché comme tel, pas être rouvert en boucle.
  const game = useMemo(() => (token ? openLive(token, start) : null), [token])
  const view = useSyncExternalStore(game?.subscribe ?? none, game?.snapshot ?? (() => null))
  return { game, view }
}
