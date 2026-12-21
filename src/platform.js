// Ce qui dépend de la plateforme (site web ou app Android) : retour arrière, son, vibration, requêtes natives.
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { getSettings } from './config'

export const isNative = () => Capacitor.isNativePlatform()

// ---------- Pile des feuilles ouvertes (le bouton retour Android ferme la plus récente) ----------
const sheetStack = []
export function pushBackHandler(fn) {
  sheetStack.push(fn)
  return () => { const i = sheetStack.lastIndexOf(fn); if (i >= 0) sheetStack.splice(i, 1) }
}
export function popBackHandler() {
  const fn = sheetStack.pop()
  if (fn) { fn(); return true }
  return false
}

// ---------- Son et vibration à l'ajout d'un livre ----------
let audioCtx
function beep() {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)()
    const t = audioCtx.currentTime
    for (const [f, d] of [[880, 0], [1320, 0.09]]) {
      const o = audioCtx.createOscillator()
      const g = audioCtx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t + d)
      g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.12)
      o.connect(g).connect(audioCtx.destination)
      o.start(t + d)
      o.stop(t + d + 0.13)
    }
  } catch { /* pas de son disponible */ }
}
async function vibrate(kind) {
  if (isNative()) {
    try {
      const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics')
      if (kind === 'error') await Haptics.notification({ type: NotificationType.Error })
      else await Haptics.impact({ style: ImpactStyle.Medium })
      return
    } catch { /* repli navigateur */ }
  }
  navigator.vibrate?.(kind === 'error' ? [40, 60, 40] : 50)
}
// kind : 'success' (livre ajouté) | 'scan' (code lu) | 'error'
export function feedback(kind = 'success') {
  const s = getSettings()
  if (s.sound !== false && kind !== 'error') beep()
  if (s.haptics !== false) vibrate(kind)
}

// ---------- Requêtes sans en-tête Origin (échange de jetons OAuth dans l'app Android) ----------
export async function postForm(url, params) {
  const body = new URLSearchParams(params)
  if (isNative()) {
    const r = await CapacitorHttp.post({ url, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, data: body.toString() })
    const data = typeof r.data === 'string' ? JSON.parse(r.data || '{}') : r.data
    return { ok: r.status >= 200 && r.status < 300, status: r.status, data }
  }
  const r = await fetch(url, { method: 'POST', body })
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }
}

// Téléchargement d'une image sans contrainte CORS (app Android uniquement).
export async function nativeGetBlob(url) {
  const r = await CapacitorHttp.get({ url, responseType: 'blob' })
  if (r.status === 404) return null
  if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`)
  const type = r.headers?.['Content-Type'] || r.headers?.['content-type'] || 'image/jpeg'
  const bin = atob(r.data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}
