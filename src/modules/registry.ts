import type { GameModule } from '../core/types'
import { g421 } from './g421'
import { yams } from './yams'
import { yams6 } from './yams6'

/** Seul endroit à modifier pour brancher un nouveau jeu. */
export const MODULES: GameModule[] = [yams, yams6, g421]

export const getModule = (id: string): GameModule | undefined => MODULES.find(m => m.id === id)

export function moduleOf(match: { gameId: string }): GameModule {
  const mod = getModule(match.gameId)
  if (!mod) throw new Error(`unknown game ${match.gameId}`)
  return mod
}
