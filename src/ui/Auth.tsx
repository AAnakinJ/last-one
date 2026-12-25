import { useEffect, useState } from 'react'
import { takeNext } from '../account/shared'
import { api, ApiError, finishGoogle, startGoogle, type Session } from '../account/api'
import type { MessageKey } from '../i18n/messages'
import { apkUrl, privacyUrl } from '../platform'
import { Die } from './bits'
import { go, useI18n } from './hooks'
import { LocaleSwitch } from './Settings'
import { saveBackup, signIn, toast, useStore } from './store'

const explain = (e: unknown): MessageKey => (e instanceof ApiError ? `auth.${e.code}` : 'auth.server')

async function enter(session: Session) {
  if ((await signIn(session)) === 'otherAccount') return toast('auth.otherAccount')
  go(takeNext(), true)
}

type Mode = 'signIn' | 'signUp' | 'verify' | 'forgot' | 'reset'

export function Auth() {
  const { t, locale } = useI18n()
  const { matches, meta } = useStore()
  const [mode, setMode] = useState<Mode>('signIn')
  const [email, setEmail] = useState(meta.account?.email ?? '')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<MessageKey | null>(null)
  /** Connexions proposées par le serveur ; null tant qu'il n'a pas répondu. */
  const [offers, setOffers] = useState<{ email: boolean; google: boolean } | null>(null)
  const ask = () => {
    setError(null)
    api<{ email: boolean; google: boolean }>('GET', '/api/config').then(setOffers).catch(e => setError(explain(e)))
  }
  useEffect(ask, [])
  const move = (m: Mode) => { setMode(m); setError(null); setCode(''); if (m === 'forgot') setPassword('') }

  async function submit() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (mode === 'signIn') await enter(await api('POST', '/api/login', { email, password }))
      if (mode === 'signUp') { await api('POST', '/api/signup', { email, password, locale }); move('verify') }
      if (mode === 'verify') await enter(await api('POST', '/api/verify', { email, code }))
      if (mode === 'forgot') { await api('POST', '/api/forgot', { email, locale }); move('reset') }
      if (mode === 'reset') await enter(await api('POST', '/api/reset', { email, code, password }))
    } catch (e) {
      setError(explain(e))
    } finally {
      setBusy(false)
    }
  }
  const withCode = mode === 'verify' || mode === 'reset'
  const withPassword = mode === 'signIn' || mode === 'signUp' || mode === 'reset'
  const action: Record<Mode, MessageKey> = { signIn: 'signIn', signUp: 'signUp', verify: 'confirm', forgot: 'sendCode', reset: 'changePassword' }

  return (
    <main className="welcome auth">
      <div className="throw" aria-hidden="true"><Die n={4} /><Die n={2} /><Die n={1} /></div>
      <div className="intro">
        <h1>Last One</h1>
        {mode === 'signIn' || mode === 'signUp' ? <p>{t('authIntro')}</p> : <h2>{t(mode === 'verify' ? 'signUp' : 'changePassword')}</h2>}
        {!meta.account && matches.length > 0 && <div className="note"><p>{t('localGames', { n: matches.length })}</p><button type="button" className="btn small" onClick={() => void saveBackup()}>{t('exportJson')}</button></div>}
        {offers?.google && !withCode && mode !== 'forgot' && (
          <>
            <button type="button" className="btn google big" disabled={busy} onClick={() => void startGoogle().catch(e => setError(explain(e)))}><GoogleMark />{t('withGoogle')}</button>
            {offers.email && <p className="or">{t('or')}</p>}
          </>
        )}
        {error && <p className="note" role="alert">{t(error)}</p>}
        {!offers && (error ? <button type="button" className="btn primary big" onClick={ask}>{t('retry')}</button> : <p role="status">{t('connecting')}</p>)}
        {offers?.email && (
          <form onSubmit={e => { e.preventDefault(); void submit() }}>
            {withCode
              ? <>
                  <p>{t('codeSent', { email })}</p>
                  <label className="field"><span>{t('code')}</span><input value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required pattern="[0-9]{6}" onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></label>
                </>
              : <label className="field"><span>{t('email')}</span><input type="email" value={email} autoComplete="email" maxLength={254} required onChange={e => setEmail(e.target.value.trim())} /></label>}
            {withPassword && (
              <label className="field"><span>{t(mode === 'reset' ? 'newPassword' : 'password')}</span>
                <input type="password" value={password} autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'} minLength={mode === 'signIn' ? undefined : 8} maxLength={200} required onChange={e => setPassword(e.target.value)} />
                {mode !== 'signIn' && <small>{t('passwordHint')}</small>}
              </label>
            )}
            <button className="btn primary big" disabled={busy}>{busy ? t('connecting') : t(action[mode])}</button>
          </form>
        )}
        <div className="links">
          {mode === 'signIn' && offers?.email && <><button type="button" onClick={() => move('signUp')}>{t('noAccount')} <b>{t('signUp')}</b></button><button type="button" onClick={() => move('forgot')}>{t('forgot')}</button></>}
          {mode !== 'signIn' && <button type="button" onClick={() => move('signIn')}>{t('haveAccount')} <b>{t('signIn')}</b></button>}
          {meta.account && <button type="button" onClick={() => go('/', true)}>{t('back')}</button>}
        </div>
        {apkUrl && <a className="btn small" href={apkUrl} download="LastOne.apk">{t('getApk')}</a>}
        <p className="hint">{t('privacy')} <a href={privacyUrl} target="_blank" rel="noreferrer">{t('privacyLink')}</a></p>
        <LocaleSwitch />
      </div>
    </main>
  )
}

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6C44.4 38 47 32 47 24.6z" />
    <path fill="#FBBC05" d="M10.5 28.6a14.5 14.5 0 010-9.2l-8-6.2a24 24 0 000 21.6l8-6.2z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-5 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.500 42.600 14.600 48 24 48z" />
  </svg>
)

let landing: { ticket: string; done: Promise<void> } | null = null
/** Retour de Google : échange le ticket à usage unique, une seule fois. */
export function AuthLanding({ ticket }: { ticket: string }) {
  const { t } = useI18n()
  useEffect(() => {
    if (landing?.ticket === ticket) return
    landing = {
      ticket,
      done: (async () => {
        try {
          if (ticket === 'cancelled') throw null
          await enter(await finishGoogle(ticket))
        } catch (e) {
          toast(e ? explain(e) : 'auth.cancelled')
          go(takeNext(), true)
        } finally {
          landing = null
        }
      })(),
    }
  }, [ticket])
  return <main className="page"><p role="status">{t('connecting')}</p></main>
}
