import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { isNative } from '../platform'
import { getSettings } from '../config'

// Light haptic tick when the threshold is reached (no sound), if vibrations are enabled.
function tick() {
  if (getSettings().haptics === false) return
  if (isNative()) import('@capacitor/haptics').then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Light })).catch(() => {})
  else navigator.vibrate?.(15)
}

const THRESHOLD = 70 // px of indicator travel needed to trigger
const MAX = 110

// Pull-to-refresh for the page scrolling on the window. Touch only, at scroll top.
// The indicator is moved straight through its ref (no React render while dragging).
export default function PullToRefresh({ onRefresh }) {
  const el = useRef(null)
  const cb = useRef(onRefresh)
  cb.current = onRefresh
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let y0 = 0, x0 = 0, pull = 0, mode = 0 // mode: 0 idle, 1 undecided, 2 pulling, 3 ignored
    let armed = false
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const draw = (p, anim) => {
      const n = el.current
      if (!n) return
      n.style.transition = anim && !reduce ? 'transform .2s, opacity .2s' : 'none'
      n.style.opacity = p > 0 ? Math.min(1, p / 40) : 0
      n.style.transform = `translate(-50%, ${p - 44}px) rotate(${reduce ? 0 : p * 3}deg)`
    }
    const move = (e) => {
      const t = e.touches[0]
      const dy = t.clientY - y0, dx = t.clientX - x0
      if (mode === 1) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        mode = dy > 0 && Math.abs(dy) > Math.abs(dx) && window.scrollY <= 0 ? 2 : 3
        if (mode === 3) return end(true)
      }
      if (mode !== 2) return
      if (dy <= 0 || window.scrollY > 0) { pull = 0; draw(0, false); return }
      if (e.cancelable) e.preventDefault()
      pull = Math.min(MAX, dy * 0.5) // resistance
      const now = pull >= THRESHOLD
      if (now && !armed) tick()
      armed = now
      draw(pull, false)
    }
    const end = (cancel) => {
      window.removeEventListener('touchmove', move)
      const go = mode === 2 && armed && !cancel
      mode = 0; armed = false; pull = 0
      if (go) {
        setBusy(true)
        draw(THRESHOLD, true)
        Promise.resolve(cb.current?.()).catch(() => {}).finally(() => { setBusy(false); draw(0, true) })
      } else draw(0, true)
    }
    const start = (e) => {
      if (mode || e.touches.length !== 1 || window.scrollY > 0) return
      if (e.target.closest?.('.scrim, .sheet, .modal, [role=dialog], .crop-stage, input, textarea')) return
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; mode = 1
      window.addEventListener('touchmove', move, { passive: false })
    }
    const up = () => mode && end(false)
    const cancel = () => mode && end(true)
    window.addEventListener('touchstart', start, { passive: true })
    window.addEventListener('touchend', up, { passive: true })
    window.addEventListener('touchcancel', cancel, { passive: true })
    return () => {
      window.removeEventListener('touchstart', start)
      window.removeEventListener('touchend', up)
      window.removeEventListener('touchcancel', cancel)
      window.removeEventListener('touchmove', move)
    }
  }, [])

  return (
    <div ref={el} className={`ptr${busy ? ' busy' : ''}`} aria-hidden="true"><Icon name="refresh" size={22} /></div>
  )
}
