import { useEffect, useState } from 'react'
import { useToast } from './Ui'
import { tx } from '../i18n'

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const up = () => setOn(true)
    const down = () => setOn(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return on
}

// Warns only once per outage; disappears when the connection is back.
export default function OfflineBanner() {
  const online = useOnline()
  const toast = useToast()
  const [dismissed, setDismissed] = useState(false)
  const [wasOffline, setWasOffline] = useState(false)
  useEffect(() => {
    if (!online) { setWasOffline(true); return }
    setDismissed(false)
    if (wasOffline) { toast(tx("Connection restored")); setWasOffline(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online])
  useEffect(() => {
    if (online || dismissed) return
    const t = setTimeout(() => setDismissed(true), 8000)
    return () => clearTimeout(t)
  }, [online, dismissed])
  if (online || dismissed) return null
  return (
    <div className="offline-bar" role="status">
      {tx("No internet connection: your books are still available, sync will resume on its own.")}
      <button onClick={() => setDismissed(true)}>OK</button>
    </div>
  )
}
