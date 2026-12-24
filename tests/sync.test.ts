import { describe, expect, it } from 'vitest'
import { matchKey, merge, nextBatch, stamp, type SyncRecord } from '../src/account/sync'
import { yams } from '../src/modules/yams'
import { k, people, play, set, start } from './helpers'

const match = play(yams, start(yams, 'A'), set(k('main', 'yams'), 50))
const map = (...r: SyncRecord[]) => new Map(r.map(x => [x.key, x]))
const wrap = (doc: unknown) => JSON.parse(JSON.stringify({ v: 1, doc }))

describe('synchronisation', () => {
  it('date toujours après la dernière version connue', () => {
    expect(stamp('match:a', map({ key: 'match:a', at: 500, dirty: false }), 100).at).toBe(501)
    expect(stamp('match:a', new Map(), 100).at).toBe(100)
  })
  it('n’envoie que le nécessaire, et une fiche absente comme supprimée', () => {
    const docs = { matches: [match], players: people('A') }
    const batch = nextBatch([{ key: matchKey(match.id), at: 1, dirty: true }, { key: 'player:p-A', at: 1, dirty: false }, { key: 'match:gone', at: 2, dirty: true }], docs)
    expect(batch.map(c => [c.key, c.body === null])).toEqual([['match:m1', false], ['match:gone', true]])
  })
  it('découpe les gros envois', () => {
    const matches = Array.from({ length: 250 }, (_, i) => ({ ...match, id: `x${i}` }))
    expect(nextBatch(matches.map(m => ({ key: matchKey(m.id), at: 1, dirty: true })), { matches, players: [] })).toHaveLength(100)
  })
  it('accepte une fiche distante valide', () => {
    const out = merge([{ key: 'match:m1', at: 9, body: wrap(match) }], new Map())
    expect(out.matches).toEqual([match])
    expect(out.records).toEqual([{ key: 'match:m1', at: 9, dirty: false }])
  })
  it('garde la saisie locale plus récente', () => {
    expect(merge([{ key: 'match:m1', at: 9, body: null }], map({ key: 'match:m1', at: 10, dirty: true })).records).toEqual([])
    expect(merge([{ key: 'match:m1', at: 11, body: null }], map({ key: 'match:m1', at: 10, dirty: true })).removed).toEqual(['match:m1'])
  })
  it('ignore une fiche illisible, falsifiée ou trop récente sans bloquer les autres', () => {
    const cheat = { ...match, entries: { ...match.entries, 's0:main:full': { value: 25 } } }
    const out = merge([
      { key: 'match:m1', at: 1, body: wrap(cheat) },
      { key: 'match:autre', at: 1, body: wrap(match) },
      { key: 'match:m1', at: 1, body: { v: 99, doc: match } },
      { key: 'player:p-A', at: 1, body: wrap(people('A')[0]) },
    ], new Map())
    expect(out.matches).toEqual([])
    expect(out.players).toHaveLength(1)
  })
})
