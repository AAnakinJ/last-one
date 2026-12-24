import { describe, expect, it } from 'vitest'
import { finishMatch } from '../src/core/engine'
import { leaderboard } from '../src/core/leaderboard'
import { g421 } from '../src/modules/g421'
import { attempt, clear, k, people, play, set, start, strike } from './helpers'

const r = (n: number, seat = 's0') => k('main', `r${n}`, seat)

describe('421', () => {
  it('additionne les manches, négatifs compris, et corrige une manche passée', () => {
    let m = play(g421, start(g421, 'A', 'B'), set(r(1), 5), set(r(1, 's1'), 3), set(r(2), -2), set(r(2, 's1'), 0))
    expect(g421.totals(m).s0!.grandTotal).toBe(3)
    m = play(g421, m, set(r(1), 10))
    expect(g421.totals(m).s0!.grandTotal).toBe(8)
    m = play(g421, m, clear(r(1)))
    expect(g421.totals(m).s0!.grandTotal).toBe(-2)
    expect(g421.verify(m).ok).toBe(true)
  })
  it('refuse décimales, excès, manche sautée et case barrée', () => {
    const m = start(g421, 'A', 'B')
    for (const a of [set(r(1), 1.5), set(r(1), 10000), set(r(2), 1), set(r(0), 1), strike(r(1))]) expect(attempt(g421, m, a).ok).toBe(false)
  })
  it('exige un nom pour terminer', () => {
    expect(() => finishMatch(g421, start(g421, 'A', 'B'), '  ', 3)).toThrow('titleRequired')
  })
  it('classe du plus haut au plus bas, ex æquo compris', () => {
    const m = finishMatch(g421, play(g421, start(g421, 'A', 'B', 'C'), set(r(1), 4), set(r(1, 's1'), 9), set(r(1, 's2'), 9)), 'Soirée', 3)
    expect(m.result!.winnerSeatIds).toEqual(['s1', 's2'])
    expect(m.result!.scores.map(s => s.rank)).toEqual([1, 1, 3])
  })
  it('ne donne pas de victoire à une partie vide', () => {
    expect(finishMatch(g421, start(g421, 'A', 'B'), 'Rien', 3).result!.winnerSeatIds).toEqual([])
  })
  it('tient le palmarès : parties en cours exclues, corrections et suppressions suivies', () => {
    const game = (id: string, a: number, b: number) =>
      finishMatch(g421, { ...play(g421, start(g421, 'A', 'B'), set(r(1), a), set(r(1, 's1'), b)), id }, id, 3)
    const g1 = game('g1', 9, 1), g2 = game('g2', 5, 5), g3 = game('g3', 7, 2)
    const players = people('A', 'B')
    const wins = (list: typeof g1[]) => Object.fromEntries(leaderboard('421', list, players).map(x => [x.name, [x.wins, x.played]]))
    expect(wins([g1, g2, g3, start(g421, 'A', 'B')])).toEqual({ A: [3, 3], B: [1, 3] })
    expect(wins([play(g421, g1, set(r(1, 's1'), 99)), g2, g3])).toEqual({ A: [2, 3], B: [2, 3] })
    expect(wins([g2])).toEqual({ A: [1, 1], B: [1, 1] })
    // Même prénom créé sur un autre téléphone : une seule ligne.
    const other = { ...g3, id: 'g4', seats: g3.seats.map(s => ({ ...s, playerId: `x-${s.name}`, name: s.name.toLowerCase() })) }
    expect(wins([g3, other])).toEqual({ A: [2, 2], B: [0, 2] })
    expect(leaderboard('yams', [g1], players)).toEqual([])
  })
})
