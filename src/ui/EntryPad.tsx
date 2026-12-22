import { useEffect, useState } from 'react'
import { cellKey } from '../core/engine'
import type { ColumnDef, EntryAction, GameModule, Match, RowDef, Seat } from '../core/types'
import { Dialog, Die } from './bits'
import { useI18n } from './hooks'

export interface Target {
  seat: Seat
  column: ColumnDef
  /** Absent pour un compteur, qui utilise `round`. */
  row?: RowDef
  round?: number
}
interface Props {
  mod: GameModule
  match: Match
  target: Target
  onAction: (a: EntryAction) => void
  onClose: () => void
}

export function EntryPad({ mod, match, target, onAction, onClose }: Props) {
  const { t, g, num } = useI18n()
  const { seat, column, row, round } = target
  const key = cellKey(seat.id, column.id, row?.id ?? `r${round}`)
  const entry = match.entries[key]
  const [dry, setDry] = useState(Boolean(entry?.dry))
  const multi = mod.sheet(match.config, match.rulesVersion).columns.length > 1
  const where = row ? g(mod, row.labelKey) : t('addPoints', { n: round! })
  const canClear = mod.validate(match, { type: 'clear', key }).ok

  if (!row) return (
    <Dialog className="pad" title={<>{seat.name}<small>{where}</small></>} onClose={onClose}>
      <Keypad initial={entry?.value} onEnter={value => onAction({ type: 'set', key, value })} />
      {canClear && <div className="actions"><button type="button" className="btn quiet" onClick={() => onAction({ type: 'clear', key })}>{t('clear')}</button></div>}
    </Dialog>
  )

  const { input } = row
  const values = input.kind === 'fixed' ? [input.value] : input.kind === 'choice' ? input.values : Array.from({ length: input.max - input.min + 1 }, (_, i) => input.min + i)
  return (
    <Dialog className="pad" title={<>{where}<small>{seat.name}{multi && `, ${g(mod, column.labelKey)}`}</small></>} onClose={onClose}>
      {column.requiresDry && (
        <label className="dry-toggle"><input type="checkbox" checked={dry} onChange={e => setDry(e.target.checked)} /><span>{t('dryToggle')}</span></label>
      )}
      {(input.kind === 'range' || row.hintKey) && <p className="hint">{input.kind === 'range' && `${t('diceSum')}. `}{row.hintKey && g(mod, row.hintKey)}</p>}
      <div className={`values ${input.kind}`}>
        {values.map((value, i) => (
          <button key={value} type="button" className={entry && !entry.struck && entry.value === value ? 'on' : ''} disabled={!mod.validate(match, { type: 'set', key, value, dry: dry || undefined }).ok}
            onClick={() => onAction({ type: 'set', key, value, dry: column.requiresDry || undefined })}>
            <b>{num(value)}</b>
            {row.face && <span className="dice">{Array.from({ length: i + 1 }, (_, j) => <Die key={j} n={row.face!} />)}</span>}
          </button>
        ))}
      </div>
      <div className="actions">
        {canClear && <button type="button" className="btn quiet" onClick={() => onAction({ type: 'clear', key })}>{t('clear')}</button>}
        {!entry?.struck && <button type="button" className="btn strike" onClick={() => onAction({ type: 'strike', key })}>{t('strike')}</button>}
      </div>
    </Dialog>
  )
}

function Keypad({ initial, onEnter }: { initial?: number; onEnter: (n: number) => void }) {
  const { t, num } = useI18n()
  const [digits, setDigits] = useState(initial === undefined ? '' : String(Math.abs(initial)))
  const [negative, setNegative] = useState((initial ?? 0) < 0)
  // Le premier chiffre tapé remplace la valeur en cours de correction.
  const [fresh, setFresh] = useState(true)
  const push = (d: string) => {
    setDigits(cur => (fresh || cur === '0' ? d : (cur + d).slice(0, 4)))
    setFresh(false)
  }
  const erase = () => { setDigits(cur => cur.slice(0, -1)); setFresh(false) }
  const enter = () => digits && onEnter((negative ? -1 : 1) * Number(digits) || 0)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) push(e.key)
      else if (e.key === 'Backspace') erase()
      else if (e.key === '-') setNegative(n => !n)
      else if (e.key === 'Enter') { e.preventDefault(); enter() }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  return (
    <div className="keypad">
      <output aria-live="polite">{negative ? '−' : ''}{digits ? num(Number(digits)) : '0'}</output>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => <button key={d} type="button" onClick={() => push(d)}>{d}</button>)}
      <button type="button" aria-label={t('sign')} onClick={() => setNegative(n => !n)}>±</button>
      <button type="button" onClick={() => push('0')}>0</button>
      <button type="button" aria-label={t('erase')} onClick={erase}>⌫</button>
      <button type="button" className="btn primary enter" disabled={!digits} onClick={enter}>{t('validate')}</button>
    </div>
  )
}
