import { useState, type CSSProperties } from 'react'
import { cellKey, splitKey } from '../core/engine'
import type { ColumnDef, GameModule, Match, Seat } from '../core/types'
import { useI18n, useLandscape } from './hooks'

interface Props {
  mod: GameModule
  match: Match
  onCell?: (seat: Seat, column: ColumnDef, round: number) => void
}

/** Portrait : liste de joueurs puis manches dessous. Paysage : tableau d'affichage en colonnes, manches sur le côté. */
export function Counter({ mod, match, onCell }: Props) {
  const { t, num } = useI18n()
  const landscape = useLandscape()
  const column = mod.sheet(match.config, match.rulesVersion).columns[0]!
  const totals = mod.totals(match)
  const at = (seat: Seat, r: number) => match.entries[cellKey(seat.id, column.id, `r${r}`)]
  const last = Math.max(0, ...Object.keys(match.entries).map(k => Number(splitKey(k).rowId.slice(1))))
  const complete = last > 0 && match.seats.every(s => at(s, last))
  // Manche ouverte à la main alors que la précédente est incomplète.
  const [opened, setOpened] = useState(0)
  const round = opened === last + 1 || complete || last === 0 ? last + 1 : last
  const best = Math.max(...match.seats.map(s => totals[s.id]!.grandTotal))
  const played = last > 0

  return (
    <div className={`counter ${landscape ? 'land' : 'port'}`}>
      <div className={`scores ${match.seats.length > 5 ? "many" : ""}`} style={{ "--cols": Math.ceil(match.seats.length / 2) } as CSSProperties}>
        {match.seats.map(s => {
          const total = totals[s.id]!.grandTotal
          const now = at(s, round)
          const inside = <>
            <span className="who">{s.name}</span>
            <strong className={`digits d${String(total).length}`}>{num(total)}</strong>
            {onCell && <span className="now">{now ? (now.value > 0 ? '+' : '') + num(now.value) : '+'}</span>}
          </>
          const cls = `score ${played && total === best ? 'lead' : ''} ${now ? 'done' : ''}`
          return onCell
            ? <button key={s.id} type="button" className={cls} onClick={() => onCell(s, column, round)}>{inside}</button>
            : <div key={s.id} className={cls}>{inside}</div>
        })}
      </div>
      {onCell && (
        <section className="rounds">
          <header>
            <h2>{t('round', { n: round })}</h2>
            <button type="button" className="btn small" disabled={round > last} onClick={() => setOpened(last + 1)}>{t('nextRound')}</button>
          </header>
          {played && (
            <div className="scroll">
              <table>
                <thead><tr><th><span className="sr">{t('rounds')}</span></th>{match.seats.map(s => <th key={s.id} scope="col"><span>{s.name}</span></th>)}</tr></thead>
                <tbody>
                  {Array.from({ length: last }, (_, i) => last - i).map(r => (
                    <tr key={r}>
                      <th scope="row">{r}</th>
                      {match.seats.map(s => {
                        const e = at(s, r)
                        return <td key={s.id}><button type="button" aria-label={`${s.name}, ${t('round', { n: r })}, ${e ? num(e.value) : t('empty')}`} onClick={() => onCell(s, column, r)}>{e ? num(e.value) : '·'}</button></td>
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
