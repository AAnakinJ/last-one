import { useCallback, useSyncExternalStore } from 'react'
import type { GameModule } from '../core/types'
import { MESSAGES, type MessageKey } from '../i18n/messages'
import { useStore } from './store'

export function useMedia(query: string) {
  const subscribe = useCallback((cb: () => void) => {
    const m = matchMedia(query)
    m.addEventListener('change', cb)
    return () => m.removeEventListener('change', cb)
  }, [query])
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches)
}
export const useLandscape = () => useMedia('(orientation: landscape)')

const onHash = (cb: () => void) => {
  addEventListener('hashchange', cb)
  return () => removeEventListener('hashchange', cb)
}
export const useHash = () => useSyncExternalStore(onHash, () => location.hash)
export const go = (path: string, replace = false) => (replace ? location.replace(`#${path}`) : void (location.hash = path))

type Vars = Record<string, string | number>
type PluralBase = { [K in MessageKey]: K extends `${infer B}.one` ? B : never }[MessageKey]

export function useI18n() {
  const { locale } = useStore().settings
  const fill = (s: string, vars: Vars = {}) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''))
  return {
    locale,
    t: (key: MessageKey, vars?: Vars) => fill(MESSAGES[locale][key], vars),
    plural: (base: PluralBase, n: number) =>
      fill(MESSAGES[locale][`${base}.${new Intl.PluralRules(locale).select(n) === 'one' ? 'one' : 'other'}` as MessageKey], { n }),
    /** Libellé fourni par un module de jeu. */
    g: (mod: GameModule, key: string) => mod.messages[locale][key] ?? key,
    num: (n: number) => n.toLocaleString(locale).replace('-', '−'),
    date: (at: number) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(at),
    list: (names: string[]) => new Intl.ListFormat(locale).format(names),
  }
}
export type I18n = ReturnType<typeof useI18n>
