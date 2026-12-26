import { NATIVE } from './platform'
import { settled } from './ui/store'

/** Écrans où rien de tapé ne serait perdu. */
export const canReload = (hash: string) => /^(#?\/?|#\/(g|m)\/.*|#[ls]=.*)$/.test(hash)

/**
 * Une appli posée sur l'écran d'accueil reste ouverte des jours : sans ça, elle garderait l'ancienne version.
 * On cherche la nouvelle à chaque retour au premier plan, et on recharge dès que personne n'est en train de saisir.
 */
export function keepFresh() {
  if (NATIVE || !('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  // Première visite : la page est déjà à jour quand le service worker en prend le contrôle.
  let known = sw.controller !== null, waiting = false
  const reload = () => {
    const typing = document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea')
    if (canReload(location.hash) && !typing && settled()) location.reload()
    else setTimeout(reload, 1000)
  }
  sw.addEventListener('controllerchange', () => {
    if (known && !waiting) {
      waiting = true
      setTimeout(reload, 300)
    }
    known = true
  })
  const look = () => { if (!document.hidden) void sw.getRegistration().then(r => r?.update()).catch(() => {}) }
  document.addEventListener('visibilitychange', look)
  setInterval(look, 30 * 60_000)
}
