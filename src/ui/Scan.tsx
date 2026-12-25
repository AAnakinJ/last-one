import { useEffect, useRef, useState } from 'react'
import { liveToken } from '../account/live'
import { decodeSnapshot } from '../share/qr'
import { ImportError } from '../storage/schema'
import { IconButton } from './bits'
import { go, useI18n } from './hooks'
import { toast } from './store'

export function Scan() {
  const { t } = useI18n()
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let stop = false
    let stream: MediaStream | undefined
    let timer = 0
    let refused = ''
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    void (async () => {
      try {
        const [{ default: jsQR }, media] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }),
        ])
        stream = media
        if (stop) return stream.getTracks().forEach(x => x.stop())
        video.current!.srcObject = stream
        await video.current!.play()
        const tick = () => {
          const v = video.current
          if (stop || !v) return
          if (v.videoWidth) {
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            ctx.drawImage(v, 0, 0)
            const hit = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data
            if (hit && hit !== refused) {
              try {
                if (!liveToken(hit)) decodeSnapshot(hit)
                return go(hit.slice(hit.indexOf('#') + 1), true)
              } catch (e) {
                refused = hit
                toast(e instanceof ImportError && hit.includes('#s=') ? `import.${e.code}` : 'scanOther')
              }
            }
          }
          timer = window.setTimeout(tick, 150)
        }
        tick()
      } catch {
        if (!stop) setError(true)
      }
    })()
    return () => {
      stop = true
      clearTimeout(timer)
      stream?.getTracks().forEach(x => x.stop())
    }
  }, [])
  return (
    <main className="page scan">
      <header className="bar"><IconButton name="back" label={t('back')} onClick={() => go('/')} /><h1>{t('scan')}</h1></header>
      {error ? <p className="note">{t('scanNoCamera')}</p> : <><video ref={video} muted playsInline /><p>{t('scanText')}</p></>}
    </main>
  )
}
