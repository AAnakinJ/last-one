import { expect, it } from 'vitest'
import { MESSAGES } from '../src/i18n/messages'
import { MODULES } from '../src/modules/registry'

const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()

it('garde les mêmes variables en FR et en EN', () => {
  for (const [key, text] of Object.entries(MESSAGES.fr)) expect(holes(MESSAGES.en[key as keyof typeof MESSAGES.en]), key).toEqual(holes(text))
})
it.each(MODULES.map(m => [m.id, m] as const))('traduit tous les libellés de %s', (_id, mod) => {
  const { columns, rows } = mod.sheet(mod.defaultConfig, mod.rulesVersion)
  const keys = ['name', 'tagline', ...columns.flatMap(c => [c.labelKey, c.shortKey]), ...(rows === 'open' ? [] : rows.flatMap(r => [r.labelKey, r.shortKey]))]
  for (const key of keys) for (const l of ['fr', 'en'] as const) expect(mod.messages[l][key], `${l} ${key}`).toBeTruthy()
  expect(Object.keys(mod.messages.en).sort()).toEqual(Object.keys(mod.messages.fr).sort())
})
