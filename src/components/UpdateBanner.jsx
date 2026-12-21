import { useEffect, useState } from 'react'
import Icon from './Icon'
import { getUpdate } from '../notifications'
import { isNative } from '../platform'
import { APP_VERSION } from '../config'
import { tx } from '../i18n'

const DISMISS = 'biblio.update.dismissed'

export function useUpdate() {
  const [u, setU] = useState(getUpdate())
  useEffect(() => {
    const h = () => setU(getUpdate())
    window.addEventListener('update-available', h)
    return () => window.removeEventListener('update-available', h)
  }, [])
  return u
}

// Opens the APK in the Android app (the system installer takes over), otherwise the release page.
export function openUpdate(u) {
  const link = (isNative() && u.apk) || u.url
  if (link) window.open(link, '_blank', 'noopener')
}

// Banner shown while a newer version exists on GitHub (can be hidden until the next version).
export default function UpdateBanner() {
  const u = useUpdate()
  const [hidden, setHidden] = useState(() => localStorage.getItem(DISMISS))
  if (!u || hidden === u.version) return null
  return (
    <div className="update-banner" role="status">
      <div className="squircle" style={{ background: '#24a148' }}><Icon name="download" /></div>
      <div className="row-body">
        <div className="row-title">{tx("Version")} {u.version} {tx("is available")}</div>
        <div className="row-sub">{tx("You have")} {APP_VERSION}{u.notes ? ` · ${u.notes}` : ''}</div>
      </div>
      <button className="btn primary" onClick={() => openUpdate(u)}>{isNative() && u.apk ? tx("Download") : tx("View")}</button>
      <button className="icon-btn" aria-label={tx("Hide until the next version")} onClick={() => { localStorage.setItem(DISMISS, u.version); setHidden(u.version) }}><Icon name="close" /></button>
    </div>
  )
}
