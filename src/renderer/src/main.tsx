import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import './styles.css'
import { App } from './App'
import { Capture } from './Capture'
import { api } from './util'

if (api.window === 'capture') document.documentElement.classList.add('capture-window')
createRoot(document.getElementById('root')!).render(api.window === 'capture' ? <Capture /> : <App />)
