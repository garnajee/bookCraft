// Profil de l'utilisateur : un identifiant unique (jamais modifié) et un pseudo libre, modifiable à volonté.
// Plusieurs personnes peuvent avoir le même pseudo : le tag (#A1B2) issu de l'identifiant les distingue.
import { useEffect, useState } from 'react'

const KEY = 'biblio.profile'

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)
}

export function getProfile() {
  let p = null
  try { p = JSON.parse(localStorage.getItem(KEY)) } catch { /* vide */ }
  if (!p?.id) {
    p = { id: newId(), pseudo: '', updatedAt: Date.now() }
    localStorage.setItem(KEY, JSON.stringify(p))
  }
  return p
}
export const me = () => getProfile().id
export const tagOf = (id) => (id || '').replace(/-/g, '').slice(0, 4).toUpperCase()
export const displayName = (pseudo, id) => `${pseudo || 'Lecteur'}#${tagOf(id)}`
export const myName = () => { const p = getProfile(); return displayName(p.pseudo, p.id) }

export function setProfile(patch) {
  const p = { ...getProfile(), ...patch, updatedAt: Date.now() }
  localStorage.setItem(KEY, JSON.stringify(p))
  window.dispatchEvent(new Event('profile'))
  return p
}

export function useProfile() {
  const [p, setP] = useState(getProfile())
  useEffect(() => {
    const h = () => setP(getProfile())
    window.addEventListener('profile', h)
    return () => window.removeEventListener('profile', h)
  }, [])
  return p
}

// Code de profil : pour retrouver la même identité sur un autre appareil (téléphone + site web).
export const profileCode = () => { const p = getProfile(); return 'PRO1.' + btoa(unescape(encodeURIComponent(JSON.stringify({ id: p.id, pseudo: p.pseudo })))) }
export function readProfileCode(code) {
  const j = JSON.parse(decodeURIComponent(escape(atob(code.trim().replace(/^PRO1\./, '')))))
  if (!j.id) throw new Error('Code de profil invalide')
  return j
}
