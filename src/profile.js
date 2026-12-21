// User profile: a unique id (never changed) and a free nickname, changeable at will.
// Several people can have the same nickname: the tag (#A1B2) derived from the id tells them apart.
import { useEffect, useState } from 'react'
import { tx } from './i18n'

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
export const displayName = (pseudo, id) => `${pseudo || tx("Reader")}#${tagOf(id)}`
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

// Profile code: to get the same identity on another device (phone + website).
export const profileCode = () => { const p = getProfile(); return 'PRO1.' + btoa(unescape(encodeURIComponent(JSON.stringify({ id: p.id, pseudo: p.pseudo })))) }
export function readProfileCode(code) {
  const j = JSON.parse(decodeURIComponent(escape(atob(code.trim().replace(/^PRO1\./, '')))))
  if (!j.id) throw new Error(tx("Invalid profile code"))
  return j
}
