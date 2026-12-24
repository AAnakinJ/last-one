import { useEffect, useRef, type ReactNode } from 'react'
import { useI18n } from './hooks'

const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [0, 1], [0, 2], [2, 0], [2, 1], [2, 2]],
}

/** L'as porte un gros point rouge, comme sur les dés de bistrot. */
export function Die({ n, className = '' }: { n: number; className?: string }) {
  return (
    <svg className={`die ${className}`} viewBox="0 0 40 40" aria-hidden="true">
      <rect className="die-side" x="1" y="3" width="38" height="36" rx="9" />
      <rect className="die-face" x="1" y="1" width="38" height="35" rx="9" />
      {PIPS[n]!.map(([x, y]) => (
        <circle key={`${x}${y}`} className={n === 1 ? 'pip ace' : 'pip'} cx={10 + x * 10} cy={8.5 + y * 10} r={n === 1 ? 6 : 3.9} />
      ))}
    </svg>
  )
}

const PATHS = {
  back: 'M15 5l-7 7 7 7', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10H9', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5',
  share: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v2M14 20h2M20 20h-2', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', close: 'M6 6l12 12M18 6L6 18',
}
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
)
export const IconButton = ({ name, label, ...rest }: { name: keyof typeof PATHS; label: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" className="icon-btn" data-back={name === 'back' || undefined} aria-label={label} title={label} {...rest}><Icon name={name} /></button>
)

export function Dialog({ title, onClose, children, className = '' }: { title: ReactNode; onClose: () => void; children: ReactNode; className?: string }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} className={className} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => e.target === ref.current && onClose()}>
      <div className="dialog-body">
        <header><h2>{title}</h2><IconButton name="close" label={t('close')} onClick={onClose} /></header>
        {children}
      </div>
    </dialog>
  )
}

export function Confirm(p: { title: string; text: string; yes: string; onYes: () => void; onClose: () => void }) {
  const { t } = useI18n()
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <p>{p.text}</p>
      <div className="actions">
        <button type="button" className="btn quiet" onClick={p.onClose}>{t('cancel')}</button>
        <button type="button" className="btn primary" onClick={p.onYes}>{p.yes}</button>
      </div>
    </Dialog>
  )
}
