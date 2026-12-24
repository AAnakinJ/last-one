import type { Match, Player } from './types'

export interface LeaderboardRow {
  playerId: string
  name: string
  wins: number
  played: number
}

/**
 * Un nom désigne un joueur, à la casse près : la même personne ajoutée sur deux téléphones
 * a deux identifiants, mais une seule ligne au palmarès. Calculé depuis les parties
 * terminées, il ne peut pas diverger de l'historique.
 */
export function leaderboard(gameId: string, matches: Match[], players: Player[]): LeaderboardRow[] {
  const rows = new Map<string, LeaderboardRow>()
  for (const m of matches) {
    if (m.gameId !== gameId || m.status !== 'finished' || !m.result) continue
    for (const seat of m.seats) {
      const name = players.find(p => p.id === seat.playerId)?.name ?? seat.name
      const id = name.toLocaleLowerCase()
      const row = rows.get(id) ?? {
        playerId: seat.playerId,
        name,
        wins: 0,
        played: 0,
      }
      row.played++
      if (m.result.winnerSeatIds.includes(seat.id)) row.wins++
      rows.set(id, row)
    }
  }
  return [...rows.values()].sort((a, b) => b.wins - a.wins || a.played - b.played || a.name.localeCompare(b.name))
}
