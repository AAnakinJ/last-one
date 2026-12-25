import '@fontsource-variable/rubik/wght.css'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import { initNative } from './platform'
import { initLive } from './ui/live'
import { init } from './ui/store'
import './ui/style.css'

initNative()
void init().then(initLive)
createRoot(document.getElementById('root')!).render(<App />)
