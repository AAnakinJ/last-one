import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

/** Vrai dans l'APK, faux dans le navigateur et la PWA. */
export const NATIVE = Capacitor.isNativePlatform()
export const PUBLIC_APP_URL = 'https://last-one.a1nakinj.com/'
/** Base des liens partagés : l'APK n'a pas d'adresse à lui, il pointe vers l'appli en ligne. */
export const shareBase = () => (NATIVE ? PUBLIC_APP_URL : location.origin + location.pathname)
export const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
/** APK de la dernière version publiée sur GitHub ; inutile dans l'APK lui-même et sur iPhone. */
export const apkUrl = NATIVE || IOS ? null : 'https://github.com/AAnakinJ/last-one/releases/latest/download/last-one.apk'
/** Dans l'APK, la page s'ouvre dans le navigateur du téléphone. */
export const privacyUrl = (NATIVE ? PUBLIC_APP_URL : '') + 'confidentialite.html'
export const authReturnUrl = () => (NATIVE ? 'lastone://auth' : location.origin + location.pathname)

/** Google interdit sa connexion dans une WebView : l'APK passe par le navigateur du téléphone. */
export const openAuth = (url: string) => (NATIVE ? Browser.open({ url }) : void location.assign(url))

export async function shareNativeFile(name: string, text: string) {
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
  await Share.share({ files: [uri] })
}

export function initNative() {
  if (!NATIVE) return
  const land = (url?: string) => {
    if (url?.startsWith('lastone://auth')) location.replace(`#${url.split('#')[1] ?? '/'}`)
  }
  void App.addListener('appUrlOpen', e => land(e.url))
  void App.getLaunchUrl().then(e => land(e?.url))
  void App.addListener('backButton', () => {
    const dialog = document.querySelector('dialog[open]')
    if (dialog) return void dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    if (['', '#/'].includes(location.hash)) void App.exitApp()
    else {
      const back = document.querySelector<HTMLButtonElement>('.bar [data-back]')
      if (back) back.click()
      else location.hash = '/'
    }
  })
}
