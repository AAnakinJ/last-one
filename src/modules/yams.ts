import { CLASSIC_ROWS, rowMessages, yamsModule } from './yamsBase'

export const yams = yamsModule(
  {
    id: 'yams',
    rulesVersion: 1,
    players: { min: 1, max: 10 },
    emblem: [5, 5, 5],
    messages: {
      fr: { ...rowMessages.fr, name: 'Yams', tagline: 'La grille classique, 13 cases', main: 'Score', 'main.short': 'Score' },
      en: { ...rowMessages.en, name: 'Yams', tagline: 'The classic sheet, 13 boxes', main: 'Score', 'main.short': 'Score' },
    },
  },
  () => ({
    columns: [{ id: 'main', labelKey: 'main', shortKey: 'main.short', order: 'free', multiplier: 1, requiresDry: false }],
    rows: CLASSIC_ROWS,
  }),
)
