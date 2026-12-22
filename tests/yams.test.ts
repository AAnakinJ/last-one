import { describe, expect, it } from 'vitest'
import { createMatch, finishMatch, undo } from '../src/core/engine'
import { yams } from '../src/modules/yams'
import { yams6, YAMS6_COLUMNS } from '../src/modules/yams6'
import { attempt, clear, k, people, play, set, start, strike, upper63 } from './helpers'

const total = (m: ReturnType<typeof start>, col = 'main', mod = yams) => mod.totals(m).s0!.columns[col]!.total
const refused = (r: ReturnType<typeof attempt>) => (r.ok ? 'accepté' : r.reason)
const ROWS = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'three', 'four', 'full', 'small', 'large', 'yams', 'chance']

describe('Yams classique', () => {
  it('a 13 lignes', () => {
    const rows = yams.sheet({}, 1).rows
    expect(rows !== 'open' && rows.map(r => r.id)).toEqual(ROWS)
  })
  it('donne 35 de bonus à 63 pile, rien à 62', () => {
    const at63 = play(yams, start(yams, 'A'), ...upper63('main'))
    expect(total(at63)).toBe(63 + 35)
    // 62 : un as de moins.
    expect(total(play(yams, at63, set(k('main', 'n1'), 2)))).toBe(62)
  })
  it('atteint 375 pour une grille parfaite', () => {
    const m = play(yams, start(yams, 'A'), ...[1, 2, 3, 4, 5, 6].map(n => set(k('main', `n${n}`), 5 * n)),
      set(k('main', 'three'), 30), set(k('main', 'four'), 30), set(k('main', 'full'), 25), set(k('main', 'small'), 30),
      set(k('main', 'large'), 40), set(k('main', 'yams'), 50), set(k('main', 'chance'), 30))
    expect(total(m)).toBe(105 + 35 + 235)
  })
  it.each([['n4', 6], ['n4', 24], ['n4', 0], ['three', 4], ['three', 31], ['full', 24], ['yams', 49], ['chance', 5.5], ['chance', NaN]])(
    'refuse %s = %s', (row, value) => {
      expect(refused(attempt(yams, start(yams, 'A'), set(k('main', row), value)))).toBe('badValue')
    })
  it('refuse une case ou un joueur inconnus', () => {
    expect(refused(attempt(yams, start(yams, 'A'), set(k('main', 'nope'), 5)))).toBe('unknownCell')
    expect(refused(attempt(yams, start(yams, 'A'), set(k('main', 'chance', 's1'), 5)))).toBe('unknownCell')
  })
  it('barre, corrige et annule jusqu’à la feuille vide', () => {
    const m0 = start(yams, 'A')
    const m1 = play(yams, m0, strike(k('main', 'yams')))
    const m2 = play(yams, m1, set(k('main', 'yams'), 50))
    const m3 = play(yams, m2, clear(k('main', 'yams')))
    expect(m3.entries).toEqual({})
    expect(undo(yams, m3, 3).entries).toEqual(m2.entries)
    expect(undo(yams, undo(yams, m3, 3), 3).entries).toEqual(m1.entries)
    expect([1, 2, 3, 4].reduce(m => undo(yams, m, 3), m3).entries).toEqual({})
  })
  it('ne journalise pas une saisie identique', () => {
    const m = play(yams, start(yams, 'A'), set(k('main', 'full'), 25))
    expect(play(yams, m, set(k('main', 'full'), 25))).toBe(m)
  })
  it('limite à 10 joueurs distincts', () => {
    expect(() => createMatch(yams, people(...'ABCDEFGHIJK'), 'x', 1)).toThrow('playerCount')
    expect(() => createMatch(yams, [], 'x', 1)).toThrow('playerCount')
    expect(() => createMatch(yams, people('A', 'A'), 'x', 1)).toThrow('duplicatePlayer')
  })
  it('recalcule le résultat quand on corrige une partie terminée', () => {
    let m = play(yams, start(yams, 'A', 'B'), set(k('main', 'chance'), 20), set(k('main', 'chance', 's1'), 10))
    m = finishMatch(yams, m, '', 5)
    expect(m.result?.winnerSeatIds).toEqual(['s0'])
    m = play(yams, m, set(k('main', 'chance', 's1'), 30))
    expect(m.result?.winnerSeatIds).toEqual(['s1'])
    expect(undo(yams, m, 6).result?.winnerSeatIds).toEqual(['s0'])
  })
})

const ROWS6 = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'plus', 'minus', 'three', 'four', 'full', 'small', 'large', 'yams', 'under8']

describe('Yams 6 colonnes', () => {
  const m0 = start(yams6, 'A')
  it('a 15 lignes, sans chance', () => {
    const rows = yams6.sheet({}, 2).rows
    expect(rows !== 'open' && rows.map(r => r.id)).toEqual(ROWS6)
  })
  it('garde − strictement sous +, dans les deux sens, colonne par colonne', () => {
    const m = play(yams6, m0, set(k('free', 'plus'), 20))
    expect(refused(attempt(yams6, m, set(k('free', 'minus'), 20)))).toBe('pairOrder')
    expect(refused(attempt(yams6, m, set(k('free', 'minus'), 25)))).toBe('pairOrder')
    expect(attempt(yams6, m, set(k('free2', 'minus'), 25)).ok).toBe(true)
    const both = play(yams6, m, set(k('free', 'minus'), 19))
    expect(refused(attempt(yams6, both, set(k('free', 'plus'), 19)))).toBe('pairOrder')
    expect(attempt(yams6, both, set(k('free', 'plus'), 21)).ok).toBe(true)
    const first = play(yams6, m0, set(k('free', 'minus'), 12))
    expect(refused(attempt(yams6, first, set(k('free', 'plus'), 12)))).toBe('pairOrder')
    expect(yams6.verify(both).ok).toBe(true)
    expect(yams6.verify({ ...both, entries: { ...both.entries, [k('free', 'minus')]: { value: 20 } } }).ok).toBe(false)
  })
  it('n’impose rien quand + ou − est barré', () => {
    expect(attempt(yams6, play(yams6, m0, strike(k('free', 'plus'))), set(k('free', 'minus'), 30)).ok).toBe(true)
    expect(attempt(yams6, play(yams6, m0, strike(k('free', 'minus'))), set(k('free', 'plus'), 5)).ok).toBe(true)
  })
  it('exclut + et − du bonus, et compte 50 pour moins de 8', () => {
    const m = play(yams6, m0, ...upper63('free2').slice(0, 5), set(k('free2', 'plus'), 30), set(k('free2', 'minus'), 29), set(k('free2', 'under8'), 50))
    expect(total(m, 'free2', yams6)).toBe((45 + 30 + 29 + 50) * 2)
    expect(refused(attempt(yams6, m0, set(k('free', 'under8'), 7)))).toBe('badValue')
  })
  it('garde la grille à 13 lignes des parties de version 1', () => {
    const old = { ...m0, rulesVersion: 1 }
    expect(attempt(yams6, old, set(k('free', 'chance'), 20)).ok).toBe(true)
    expect(refused(attempt(yams6, old, set(k('free', 'plus'), 20)))).toBe('unknownCell')
  })
  it('respecte l’ordre strict des colonnes', () => {
    expect(YAMS6_COLUMNS.map(c => [c.order, c.multiplier, c.requiresDry])).toEqual([
      ['down', 1, false], ['up', 1, false], ['free', 1, false], ['free', 2, false], ['free', 1, true], ['free', 2, true],
    ])
  })
  it.each([['down', ROWS6], ['up', [...ROWS6].reverse()]] as const)('impose l’ordre de la colonne %s, en barrant pour avancer', (col, order) => {
    let m = m0
    for (const [i, row] of order.entries()) {
      for (const later of order.slice(i + 1)) {
        expect(yams6.cellStatus(m, k(col, later))).toBe('locked')
        expect(refused(attempt(yams6, m, strike(k(col, later))))).toBe('forcedOrder')
      }
      expect(yams6.cellStatus(m, k(col, row))).toBe('open')
      m = play(yams6, m, strike(k(col, row)))
    }
    expect(total(m, col, yams6)).toBe(0)
  })
  it('laisse les autres colonnes libres', () => {
    for (const c of ['free', 'free2', 'dry', 'dry2']) for (const r of ROWS6) expect(yams6.cellStatus(m0, k(c, r))).toBe('open')
  })
  it('corrige une case passée forcée mais n’efface que la dernière', () => {
    const m = play(yams6, m0, set(k('down', 'n1'), 3), set(k('down', 'n2'), 6), strike(k('down', 'n3')))
    expect(attempt(yams6, m, set(k('down', 'n1'), 5)).ok).toBe(true)
    expect(attempt(yams6, m, strike(k('down', 'n1'))).ok).toBe(true)
    expect(refused(attempt(yams6, m, clear(k('down', 'n1'))))).toBe('clearOrder')
    expect(attempt(yams6, m, clear(k('down', 'n3'))).ok).toBe(true)
    const up = play(yams6, m0, set(k('up', 'under8'), 50), set(k('up', 'yams'), 50))
    expect(refused(attempt(yams6, up, clear(k('up', 'under8'))))).toBe('clearOrder')
    expect(attempt(yams6, up, clear(k('up', 'yams'))).ok).toBe(true)
  })
  it.each(['dry', 'dry2'])('verrouille %s sans « sec », sauf pour barrer', col => {
    expect(refused(attempt(yams6, m0, set(k(col, 'full'), 25)))).toBe('needsDry')
    expect(play(yams6, m0, set(k(col, 'full'), 25, true)).entries[k(col, 'full')]).toEqual({ value: 25, dry: true })
    expect(attempt(yams6, m0, strike(k(col, 'full'))).ok).toBe(true)
  })
  it('refuse « sec » hors des colonnes sec', () => {
    expect(refused(attempt(yams6, m0, set(k('free', 'full'), 25, true)))).toBe('badValue')
  })
  it('double le total, bonus inclus, dans les colonnes 4 et 6 seulement', () => {
    const m = play(yams6, m0, ...upper63('down'), ...upper63('free'), ...upper63('free2'), ...upper63('dry', true), ...upper63('dry2', true),
      set(k('free2', 'yams'), 50))
    expect(total(m, 'down', yams6)).toBe(98)
    expect(total(m, 'free', yams6)).toBe(98)
    expect(total(m, 'free2', yams6)).toBe((63 + 35 + 50) * 2)
    expect(total(m, 'dry', yams6)).toBe(98)
    expect(total(m, 'dry2', yams6)).toBe(196)
    expect(yams6.totals(m).s0!.grandTotal).toBe(98 * 3 + 296 + 196)
  })
})
