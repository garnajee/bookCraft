import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import { ensureDefaultLibrary } from './db'
import { startAutoSync } from './sync/engine'
import { getSettings } from './config'
import { startFeed } from './notifications'
import { initNativeOAuth } from './sync/oauth'
import { trimCoverCache } from './covers'

const theme = getSettings().theme
if (theme && theme !== 'system') document.documentElement.dataset.theme = theme

initNativeOAuth()
ensureDefaultLibrary().then(() => {
  if (location.pathname.startsWith('/oauth')) return
  startAutoSync()
  startFeed()
  setTimeout(() => trimCoverCache().catch(() => {}), 5000)
})

if ('serviceWorker' in navigator && location.protocol === 'https:' && !location.hostname.match(/^(localhost|127\.)/)) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
