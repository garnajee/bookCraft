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
import { prefetch } from './trendingStore'
import { startAppUpdater } from './appUpdater'

const theme = getSettings().theme
if (theme && theme !== 'system') document.documentElement.dataset.theme = theme

initNativeOAuth()
startAppUpdater()
ensureDefaultLibrary().then(() => {
  if (location.pathname.startsWith('/oauth')) return
  startAutoSync()
  startFeed()
  setTimeout(() => trimCoverCache().catch(() => {}), 5000)
  // Today’s trending books are ready before the tab is opened.
  setTimeout(() => prefetch(['ol:daily', 'ol:weekly']), 2500)
})

if ('serviceWorker' in navigator && location.protocol === 'https:' && !location.hostname.match(/^(localhost|127\.)/)) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
