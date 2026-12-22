import type { ColumnDef, RowDef } from '../core/types'
import { CLASSIC_ROWS, rowMessages, yamsModule } from './yamsBase'

const column = (id: string, order: ColumnDef['order'], multiplier: 1 | 2, requiresDry: boolean): ColumnDef => ({
  id, labelKey: id, shortKey: `${id}.short`, order, multiplier, requiresDry,
})

export const YAMS6_COLUMNS: ColumnDef[] = [
  column('down', 'down', 1, false),
  column('up', 'up', 1, false),
  column('free', 'free', 1, false),
  column('free2', 'free', 2, false),
  column('dry', 'free', 1, true),
  column('dry2', 'free', 2, true),
]

const sum = { kind: 'range', min: 5, max: 30 } as const

/** Lignes propres au 6 colonnes : + et − remplacent la chance, « moins de 8 » suit le yams. */
export const YAMS6_ROWS: RowDef[] = [
  ...CLASSIC_ROWS.filter(r => r.section === 'upper'),
  { id: 'plus', labelKey: 'plus', shortKey: 'plus.short', section: 'lower', input: sum, versus: { rowId: 'minus', must: 'above' }, hintKey: 'plus.hint' },
  { id: 'minus', labelKey: 'minus', shortKey: 'minus.short', section: 'lower', input: sum, versus: { rowId: 'plus', must: 'below' }, hintKey: 'minus.hint' },
  ...CLASSIC_ROWS.filter(r => r.section === 'lower' && r.id !== 'chance'),
  { id: 'under8', labelKey: 'under8', shortKey: 'under8.short', section: 'lower', input: { kind: 'fixed', value: 50 }, hintKey: 'under8.hint' },
]

export const yams6 = yamsModule(
  {
    id: 'yams6',
    rulesVersion: 2,
    players: { min: 1, max: 6 },
    emblem: [1, 2, 3, 4, 5, 6],
    messages: {
      fr: {
        ...rowMessages.fr, name: 'Yams 6 colonnes', tagline: 'Forcées, libres et sec, avec doublage',
        plus: '+ Plus', 'plus.short': '+', 'plus.hint': 'Strictement supérieur à la ligne −.', minus: '− Moins', 'minus.short': '−', 'minus.hint': 'Strictement inférieur à la ligne +.',
        under8: 'Moins de 8', 'under8.short': '< 8', 'under8.hint': 'La somme des 5 dés doit être strictement inférieure à 8.',
        down: 'Descendante', 'down.short': 'Desc.', up: 'Montante', 'up.short': 'Mont.', free: 'Libre', 'free.short': 'Libre',
        free2: 'Libre ×2', 'free2.short': 'Libre ×2', dry: 'Sec', 'dry.short': 'Sec', dry2: 'Sec ×2', 'dry2.short': 'Sec ×2',
      },
      en: {
        ...rowMessages.en, name: 'Six-column Yams', tagline: 'Forced, free and one-roll, with doubling',
        plus: '+ High', 'plus.short': '+', 'plus.hint': 'Strictly higher than the − row.', minus: '− Low', 'minus.short': '−', 'minus.hint': 'Strictly lower than the + row.',
        under8: 'Under 8', 'under8.short': '< 8', 'under8.hint': 'All 5 dice must add up to strictly less than 8.',
        down: 'Downward', 'down.short': 'Down', up: 'Upward', 'up.short': 'Up', free: 'Free', 'free.short': 'Free',
        free2: 'Free ×2', 'free2.short': 'Free ×2', dry: 'One-roll', 'dry.short': 'Dry', dry2: 'One-roll ×2', 'dry2.short': 'Dry ×2',
      },
    },
  },
  // Version 1 : grille provisoire à 13 lignes, gardée pour les parties déjà commencées.
  rulesVersion => ({ columns: YAMS6_COLUMNS, rows: rulesVersion >= 2 ? YAMS6_ROWS : CLASSIC_ROWS }),
)
