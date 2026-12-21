import { useEffect, useState } from 'react'
import { useToast } from './Ui'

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

// Prévient une seule fois par coupure ; disparaît au retour de la connexion.
export default function OfflineBanner() {
  const online = useOnline()
  const toast = useToast()
  const [dismissed, setDismissed] = useState(false)
  const [wasOffline, setWasOffline] = useState(false)
  useEffect(() => {
    if (!online) { setWasOffline(true); return }
    setDismissed(false)
    if (wasOffline) { toast('Connexion rétablie'); setWasOffline(false) }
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
      Pas de connexion internet : vos livres restent disponibles, la synchro reprendra toute seule.
      <button onClick={() => setDismissed(true)}>OK</button>
    </div>
  )
}
