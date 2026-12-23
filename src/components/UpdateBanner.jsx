import { useEffect, useState } from 'react'
import Icon from './Icon'
import { getUpdate } from '../notifications'
import { isNative } from '../platform'
import { APP_VERSION } from '../config'
import { tx } from '../i18n'
import { getUpdaterState, openAppUpdate } from '../appUpdater'

const DISMISS = 'biblio.update.dismissed'

export function useUpdate() {
  const [u, setU] = useState(getUpdate())
  useEffect(() => {
    const h = () => setU(getUpdate())
    window.addEventListener('update-available', h)
    window.addEventListener('settings', h)
    return () => { window.removeEventListener('update-available', h); window.removeEventListener('settings', h) }
  }, [])
  return u
}

// Opens the APK in the Android app (the system installer takes over), otherwise the release page.
export const openUpdate = openAppUpdate

export function useUpdaterState() {
  const [state, setState] = useState(getUpdaterState())
  useEffect(() => {
    const change = () => setState(getUpdaterState())
    window.addEventListener('app-update-state', change)
    return () => window.removeEventListener('app-update-state', change)
  }, [])
  return state
}

export function updateStatus(state) {
  if (state.phase === 'downloading') return state.total > 0 ? tx('Downloading update: {0}%', [Math.min(100, Math.round(state.bytes / state.total * 100))]) : tx('Downloading update…')
  if (state.phase === 'ready') return tx('Update ready to install')
  if (state.phase === 'permission') return tx('Allow BookCraft to install updates')
  if (state.phase === 'confirmation') return tx('Confirm the update in Android')
  if (state.phase === 'installing') return tx('Installing update…')
  if (state.phase === 'error') return ['signature', 'checksum', 'package', 'version'].includes(state.error) ? tx('Update verification failed. Check the configured source.') : tx('Update failed. Tap to retry.')
  return ''
}

// Banner shown while a newer version exists on GitHub (can be hidden until the next version).
export default function UpdateBanner() {
  const u = useUpdate()
  const state = useUpdaterState()
  const [hidden, setHidden] = useState(() => localStorage.getItem(DISMISS))
  if (!u || hidden === u.version) return null
  return (
    <div className="update-banner" role="status">
      <div className="squircle" style={{ background: '#24a148' }}><Icon name="download" /></div>
      <div className="row-body">
        <div className="row-title">{tx("Version")} {u.version} {tx("is available")}</div>
        <div className="row-sub">{updateStatus(state) || `${tx("You have")} ${APP_VERSION}${u.notes ? ` · ${u.notes}` : ''}`}</div>
      </div>
      <button className="btn primary" disabled={['downloading', 'installing'].includes(state.phase)} onClick={() => openUpdate(u)}>{isNative() && u.apk ? tx(state.phase === 'permission' ? 'Allow' : ['ready', 'confirmation'].includes(state.phase) ? 'Install' : state.phase === 'error' ? 'Retry' : 'Update') : tx("View")}</button>
      <button className="icon-btn" aria-label={tx("Hide until the next version")} onClick={() => { localStorage.setItem(DISMISS, u.version); setHidden(u.version) }}><Icon name="close" /></button>
    </div>
  )
}
