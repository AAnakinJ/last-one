import { Fragment, useState, type CSSProperties } from 'react'
import { cellKey } from '../core/engine'
import type { ColumnDef, GameModule, Match, RowDef, Seat, Section } from '../core/types'
import { Die } from './bits'
import { useI18n, useLandscape } from './hooks'

interface Lane {
  seat: Seat
  column: ColumnDef
  head: string
  full: string
}
interface Props {
  mod: GameModule
  match: Match
  onCell?: (seat: Seat, column: ColumnDef, row: RowDef) => void
}

/**
 * Une « bande » est une colonne de score : un joueur s'il n'y a qu'une colonne par joueur,
 * sinon une colonne du joueur affiché. Portrait : bandes verticales. Paysage : tableau
 * transposé, une bande par ligne, et les joueurs dans un rail latéral.
 */
export function Grid({ mod, match, onCell }: Props) {
  const { g, t, num } = useI18n()
  const landscape = useLandscape()
  const [current, setCurrent] = useState(match.seats[0]!.id)
  const { columns, rows } = mod.sheet(match.config, match.rulesVersion)
  if (rows === 'open') return null
  const multi = columns.length > 1
  const totals = mod.totals(match)
  const seat = match.seats.find(s => s.id === current) ?? match.seats[0]!
  const lanes: Lane[] = multi
    ? columns.map(column => ({ seat, column, head: g(mod, column.shortKey), full: g(mod, column.labelKey) }))
    : match.seats.map(s => ({ seat: s, column: columns[0]!, head: s.name, full: s.name }))
  const best = Math.max(...match.seats.map(s => totals[s.id]!.grandTotal))
  const leads = (id: string) => best > 0 && totals[id]!.grandTotal === best
  const laneTotals = (l: Lane) => totals[l.seat.id]!.columns[l.column.id]!
  const sections: Section[] = ['upper', 'lower']
  const linesOf = (s: Section) => laneTotals(lanes[0]!).lines.filter(l => l.after === s)

  const rowHead = (r: RowDef) => r.face
    ? <><Die n={r.face} /><span className="sr">{g(mod, r.labelKey)}</span></>
    : <span title={g(mod, r.labelKey)} className={g(mod, r.shortKey).length <= 3 ? 'flat' : ''}>{landscape ? g(mod, r.shortKey) : g(mod, r.labelKey)}</span>

  const cell = (l: Lane, r: RowDef) => {
    const key = cellKey(l.seat.id, l.column.id, r.id)
    const entry = match.entries[key]
    const status = mod.cellStatus(match, key)
    const next = status === 'open' && l.column.order !== 'free'
    const spoken = entry ? (entry.struck ? t('struck') : num(entry.value)) : t(status === 'locked' ? 'locked' : 'empty')
    const content = entry ? (entry.struck ? <span className="struck">✕</span> : num(entry.value)) : null
    return (
      <td key={key} className={`cell ${status} ${next ? 'next' : ''} ${l.column.requiresDry ? 'dry' : ''}`}>
        {onCell
          ? <button type="button" aria-label={`${l.full}, ${g(mod, r.labelKey)}, ${spoken}`} onClick={() => onCell(l.seat, l.column, r)}>{content}</button>
          : <span className="static">{content}</span>}
      </td>
    )
  }
  const line = (l: Lane, id: string) => {
    const value = laneTotals(l).lines.find(x => x.id === id)!.value
    return <td key={`${l.seat.id}${l.column.id}${id}`} className={`sub ${id === 'bonus' && value ? 'won' : ''}`}>{num(value)}</td>
  }
  const total = (l: Lane) => (
    <td key={`${l.seat.id}${l.column.id}`} className={`total ${!multi && leads(l.seat.id) ? 'lead' : ''}`}>{num(laneTotals(l).total)}</td>
  )

  const picker = multi && (
    <div className="seats" role="tablist" aria-label={t('players')}>
      {match.seats.map(s => (
        <button key={s.id} type="button" role="tab" aria-selected={s.id === seat.id} className={leads(s.id) ? 'lead' : ''} onClick={() => setCurrent(s.id)}>
          <span>{s.name}</span><strong>{num(totals[s.id]!.grandTotal)}</strong>
        </button>
      ))}
    </div>
  )

  return (
    <div className={`board ${landscape ? 'land' : 'port'} ${multi ? 'multi' : 'single'}`}>
      {picker}
      <div className="sheet" style={{ "--lanes": lanes.length, "--rows": rows.length + 3 } as CSSProperties}>
        {landscape ? (
          <table>
            <thead><tr>
              <td className="corner" />
              {sections.map(s => (
                <Fragment key={s}>
                  {rows.filter(r => r.section === s).map(r => <th key={r.id} scope="col">{rowHead(r)}</th>)}
                  {linesOf(s).map(l => <th key={l.id} scope="col" className="sub">{g(mod, l.labelKey)}</th>)}
                </Fragment>
              ))}
              <th scope="col" className="total">{t('total')}</th>
            </tr></thead>
            <tbody>
              {lanes.map(l => (
                <tr key={l.seat.id + l.column.id}>
                  <th scope="row"><span>{l.full}</span></th>
                  {sections.map(s => (
                    <Fragment key={s}>
                      {rows.filter(r => r.section === s).map(r => cell(l, r))}
                      {linesOf(s).map(x => line(l, x.id))}
                    </Fragment>
                  ))}
                  {total(l)}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table>
            <thead><tr>
              <td className="corner" />
              {lanes.map(l => <th key={l.seat.id + l.column.id} scope="col" title={l.full}><span>{l.head}</span></th>)}
            </tr></thead>
            <tbody>
              {sections.map(s => (
                <Fragment key={s}>
                  {rows.filter(r => r.section === s).map(r => <tr key={r.id}><th scope="row">{rowHead(r)}</th>{lanes.map(l => cell(l, r))}</tr>)}
                  {linesOf(s).map(x => <tr key={x.id} className="sub"><th scope="row">{g(mod, x.labelKey)}</th>{lanes.map(l => line(l, x.id))}</tr>)}
                </Fragment>
              ))}
            </tbody>
            <tfoot><tr><th scope="row">{t('total')}</th>{lanes.map(total)}</tr></tfoot>
          </table>
        )}
      </div>
    </div>
  )
}
