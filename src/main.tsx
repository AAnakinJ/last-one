import '@fontsource-variable/rubik/wght.css'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import { init } from './ui/store'
import './ui/style.css'

void init()
createRoot(document.getElementById('root')!).render(<App />)
