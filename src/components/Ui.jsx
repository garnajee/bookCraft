import { useEffect, useRef, useState, createContext, useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { pushBackHandler } from '../platform'
import { useUnreadCount } from '../notifications'
import { cfg } from '../config'
import { tx, txn, lang } from '../i18n'

// One UI page: large title area, then a compact bar that appears when scrolling.
export function Page({ title, sub, onTitleClick, back, actions, children, heroExtra }) {
  const ref = useRef(null)
  const [collapsed, setCollapsed] = useState(false)
  const navigate = useNavigate()
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setCollapsed(!e.isIntersecting), { rootMargin: '-56px 0px 0px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => { document.title = title ? `${title} · BookCraft` : 'BookCraft' }, [title])
  return (
    <div className="page">
      <div className={`toolbar${collapsed ? ' collapsed' : ''}`}>
        {back && (
          <button className="icon-btn" aria-label={tx("Back")} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(back === true ? '/' : back))}>
            <Icon name="back" />
          </button>
        )}
        <div className="toolbar-title">{title}</div>
        {actions}
      </div>
      <header className="hero">
        {onTitleClick ? (
          <button className="hero-tap" onClick={onTitleClick}>
            <h1 className="hero-title" ref={ref}>{title}</h1>
            <Icon name="chevronDown" />
          </button>
        ) : (
          <h1 className="hero-title" ref={ref}>{title}</h1>
        )}
        {sub && <div className="hero-sub">{sub}</div>}
        {heroExtra}
      </header>
      {children}
    </div>
  )
}

export const Card = ({ children, pad, style }) => <div className={`card${pad ? ' card-pad' : ''}`} style={style}>{children}</div>
export const Label = ({ children }) => <div className="section-label">{children}</div>

export function Row({ icon, color, title, sub, end, onClick, to, chevron, danger, disabled, subAccent, className = '' }) {
  const navigate = useNavigate()
  const cls = `row${icon ? ' with-icon' : ''}${danger ? ' danger' : ''}${disabled ? ' disabled' : ''}${className ? ' ' + className : ''}`
  const body = (
    <>
      {icon && <div className="squircle" style={{ background: color || 'var(--accent)' }}><Icon name={icon} /></div>}
      <div className="row-body">
        <div className="row-title">{title}</div>
        {sub && <div className={`row-sub${subAccent ? ' accent' : ''}`}>{sub}</div>}
      </div>
      {end !== undefined && <div className="row-end">{end}</div>}
      {chevron && <div className="row-end"><Icon name="chevron" size={18} /></div>}
    </>
  )
  if (onClick || to) {
    const go = onClick || (() => navigate(to))
    return <div role="button" tabIndex={0} className={`${cls} clickable`} onClick={go} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && go(e)}>{body}</div>
  }
  return <div className={cls}>{body}</div>
}

export function Switch({ checked, onChange, label }) {
  return (
    <label className="switch" aria-label={label}>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  )
}

export function Sheet({ open, onClose, title, children, actions }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const h = (e) => e.key === 'Escape' && closeRef.current?.()
    window.addEventListener('keydown', h)
    // Android back button: closes the sheet instead of leaving the screen.
    const pop = pushBackHandler(() => closeRef.current?.())
    return () => { window.removeEventListener('keydown', h); pop() }
  }, [open])
  if (!open) return null
  // Rendered at the document root: never nested inside a button or a file input.
  return createPortal(
    <div className="scrim" onClick={(e) => { e.stopPropagation(); onClose?.() }}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        {title && <div className="sheet-title">{title}</div>}
        {children}
        {actions && <div className="sheet-actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Field({ label, value, onChange, type = 'text', placeholder, multiline, options, inputMode, autoFocus }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {options ? (
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o || '—'}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
        </select>
      ) : multiline ? (
        <textarea value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input type={type} value={value ?? ''} placeholder={placeholder} inputMode={inputMode} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  )
}

// Short notifications
const ToastCtx = createContext(() => {})
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState(null)
  const timer = useRef()
  const show = (m) => {
    setMsg(m)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMsg(null), 3200)
  }
  useEffect(() => {
    // New internal notification: short banner.
    const h = (e) => show(`🔔 ${e.detail.title}`)
    const t = (e) => show(e.detail)
    window.addEventListener('notification', h)
    window.addEventListener('app-toast', t)
    return () => { window.removeEventListener('notification', h); window.removeEventListener('app-toast', t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

export const Spinner = () => <div className="spinner" />

export function Empty({ icon = 'book', title, text, children }) {
  return (
    <div className="empty">
      <div className="empty-art"><Icon name={icon} /></div>
      <div className="big">{title}</div>
      {text && <div>{text}</div>}
      {children && <div className="btn-row mt" style={{ justifyContent: 'center' }}>{children}</div>}
    </div>
  )
}

export function Stars({ value = 0, onChange, size = 22 }) {
  return (
    <div className="stars">
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" className={`star${i <= value ? ' on' : ''}`} aria-label={txn(i, '{0} star|{0} stars')} onClick={() => onChange?.(i === value ? 0 : i)} disabled={!onChange}>
          <Icon name="star" size={size} />
        </button>
      ))}
    </div>
  )
}

export function timeAgo(t) {
  if (!t) return tx('never')
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return tx("just now")
  if (s < 3600) return tx("{0} min ago", [Math.round(s / 60)])
  if (s < 86400) return tx("{0} h ago", [Math.round(s / 3600)])
  return new Date(t).toLocaleDateString(lang, { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// Bell for internal notifications, with the unread count.
export function Bell() {
  const navigate = useNavigate()
  const n = useUnreadCount()
  return (
    <button className="icon-btn bell" aria-label={n ? tx('Notifications ({0} unread)', [n]) : tx('Notifications')} onClick={() => navigate('/notifications')}>
      <Icon name="bell" />
      {n > 0 && <span className="count">{n > 9 ? '9+' : n}</span>}
    </button>
  )
}

// (i) button: opens a short help, with a link to the full documentation when it is published.
export function InfoButton({ title, children, doc }) {
  const [open, setOpen] = useState(false)
  const base = cfg('docsUrl')
  return (
    <>
      <button type="button" className="info-btn" aria-label={`Aide : ${title}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true) }}><Icon name="info" size={20} /></button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}
        actions={<>{base && doc && <a className="btn text" href={`${base.replace(/\/$/, '')}/${doc}`} target="_blank" rel="noreferrer">{tx("Full documentation")}</a>}<button className="btn text" onClick={() => setOpen(false)}>{tx("Close")}</button></>}>
        <div className="doc">{children}</div>
      </Sheet>
    </>
  )
}
