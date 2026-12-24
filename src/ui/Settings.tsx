import { useEffect, useRef, useState } from 'react'
import { parseBackup } from '../storage/backup'
import { ImportError } from '../storage/schema'
import { Confirm, IconButton } from './bits'
import { go, useI18n, useMedia } from './hooks'
import { ACCOUNTS, ApiError } from '../account/api'
import { NATIVE, IOS, apkUrl, privacyUrl } from '../platform'
import { deleteAccount, restore, signOut, syncNow, saveBackup, setLocale, toast, useStore } from './store'

interface InstallEvent extends Event { prompt(): Promise<unknown> }
let installEvent: InstallEvent | null = null
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e as InstallEvent })

export function LocaleSwitch() {
  const { t, locale } = useI18n()
  return (
    <div className="locale" role="group" aria-label={t('language')}>
      <button type="button" lang="fr" aria-pressed={locale === 'fr'} onClick={() => setLocale('fr')}>Français</button>
      <button type="button" lang="en" aria-pressed={locale === 'en'} onClick={() => setLocale('en')}>English</button>
    </div>
  )
}

export function RestoreButton({ className = 'btn', onDone }: { className?: string; onDone?: () => void }) {
  const { t, date } = useI18n()
  const input = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<ReturnType<typeof parseBackup> | null>(null)
  const { matches } = useStore()
  const apply = async (data: ReturnType<typeof parseBackup>) => {
    setPending(null)
    await restore(data)
    onDone?.()
  }
  return (
    <>
      <button type="button" className={className} onClick={() => input.current!.click()}>{t('importJson')}</button>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={async e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        try {
          const data = parseBackup(await file.text())
          if (matches.length) setPending(data)
          else await apply(data)
        } catch (err) {
          toast(err instanceof ImportError ? `import.${err.code}` : 'import.malformed')
        }
      }} />
      {pending && <Confirm title={t('confirmImport')} text={t('confirmImportText', { date: date(pending.exportedAt), n: pending.matches.length })} yes={t('confirmImportYes')}
        onClose={() => setPending(null)} onYes={() => void apply(pending)} />}
    </>
  )
}

export function Settings() {
  const { t, date } = useI18n()
  const { meta } = useStore()
  const standalone = useMedia('(display-mode: standalone)')
  const [canPrompt, setCanPrompt] = useState(Boolean(installEvent))
  useEffect(() => {
    const on = () => setCanPrompt(true)
    addEventListener('beforeinstallprompt', on)
    return () => removeEventListener('beforeinstallprompt', on)
  }, [])
  return (
    <main className="page">
      <header className="bar"><IconButton name="back" label={t('back')} onClick={() => go('/')} /><h1>{t('settings')}</h1></header>
      <section><h2>{t('language')}</h2><LocaleSwitch /></section>
      {ACCOUNTS && meta.account && <AccountSection />}
      <section>
        <h2>{t('backup')}</h2>
        <p>{t(meta.account ? 'backupTextAccount' : 'backupText')}</p>
        <p className="hint">{meta.lastExportAt ? t('lastExport', { date: date(meta.lastExportAt) }) : t('neverExported')}</p>
        <div className="actions start"><button type="button" className="btn primary" onClick={() => void saveBackup()}>{t('exportJson')}</button><RestoreButton /></div>
      </section>
      {!NATIVE && <section>
        <h2>{t('install')}</h2>
        {standalone ? <p>{t('installed')}</p>
          : canPrompt ? <button type="button" className="btn" onClick={() => { void installEvent?.prompt(); installEvent = null; setCanPrompt(false) }}>{t('install')}</button>
          : <p>{t(IOS ? 'installIos' : 'installOther')}</p>}
        {apkUrl && <div className="actions start"><a className="btn" href={apkUrl} download="LastOne.apk">{t('getApk')}</a></div>}
      </section>}
      <p className="hint">Last One {__APP_VERSION__}{ACCOUNTS && <> · <a href={privacyUrl} target="_blank" rel="noreferrer">{t('privacyLink')}</a></>}</p>
    </main>
  )
}

function AccountSection() {
  const { t, plural } = useI18n()
  const { meta, pending, syncing } = useStore()
  const [ask, setAsk] = useState<'out' | 'delete' | null>(null)
  const account = meta.account!
  return (
    <section>
      <h2>{t('account')}</h2>
      <p><b>{account.email}</b></p>
      <p className="hint" role="status">{account.expired ? t('expired') : syncing ? t('syncing') : pending ? plural('pending', pending) : t('synced')}</p>
      <div className="actions start">
        {account.expired && <button type="button" className="btn primary" onClick={() => go('/login')}>{t('signIn')}</button>}
        {!account.expired && pending > 0 && <button type="button" className="btn" disabled={syncing} onClick={() => void syncNow()}>{t('syncRetry')}</button>}
        <button type="button" className="btn" onClick={async () => { if (pending) await syncNow(); setAsk('out') }}>{t('signOut')}</button>
        {!account.expired && <button type="button" className="btn" onClick={() => setAsk('delete')}>{t('deleteAccount')}</button>}
      </div>
      {ask === 'out' && <Confirm title={t('confirmSignOut')} text={pending ? t('signOutLoss', { n: pending }) : t('signOutText')} yes={t('signOut')} onClose={() => setAsk(null)}
        onYes={() => { go('/', true); void signOut() }} />}
      {ask === 'delete' && <Confirm title={t('confirmDelete')} text={t('deleteText')} yes={t('deleteYes')} onClose={() => setAsk(null)}
        onYes={async () => {
          setAsk(null)
          try {
            await deleteAccount()
            go('/', true)
            toast('deleted')
          } catch (e) {
            toast(e instanceof ApiError ? `auth.${e.code}` : 'auth.server')
          }
        }} />}
    </section>
  )
}
