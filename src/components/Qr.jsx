import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sheet, useToast } from './Ui'
import Icon from './Icon'
import Scanner from './Scanner'
import { isNative } from '../platform'
import { tx } from '../i18n'

// QR codes carry exactly the text code (PRO1.… / BIB1.…): nothing more.
// The generator (qrcode-generator, ~20 KB) is only loaded when a QR code is displayed.
let genP
const generator = () => (genP ||= import('qrcode-generator').then((m) => m.default))

async function qrPath(text) {
  const qrcode = await generator()
  // Low error correction for long texts keeps the modules big enough to scan on a phone screen.
  const q = qrcode(0, text.length > 200 ? 'L' : 'M')
  q.addData(text, 'Byte')
  q.make()
  const n = q.getModuleCount()
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`
  return { n, d }
}

function QrSvg({ text, size }) {
  const [qr, setQr] = useState(null)
  useEffect(() => { let off = false; qrPath(text).then((r) => !off && setQr(r)).catch(() => {}); return () => { off = true } }, [text])
  const box = qr ? qr.n + 8 : 1
  return (
    <svg className="qr-svg" viewBox={`0 0 ${box} ${box}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label="QR code">
      <rect width={box} height={box} fill="#fff" />
      {qr && <path d={qr.d} fill="#000" />}
    </svg>
  )
}

// Small QR code; a tap enlarges it in a sheet (easier to scan from another phone).
export function QrCode({ text, title }) {
  const [big, setBig] = useState(false)
  if (!text) return null
  return (
    <>
      <button className="qr-small" onClick={() => setBig(true)} aria-label={tx("Enlarge the QR code")}>
        <QrSvg text={text} size={150} />
        <span className="qr-hint">{tx("Tap to enlarge")}</span>
      </button>
      <Sheet open={big} onClose={() => setBig(false)} title={title} actions={<button className="btn text" onClick={() => setBig(false)}>{tx("Close")}</button>}>
        <div className="qr-big"><QrSvg text={text} size={320} /></div>
      </Sheet>
    </>
  )
}

// Camera scan of a QR code; `prefix` ('PRO1.', 'BIB1.') rejects anything that is not a BookCraft code.
export function QrScan({ open, onClose, prefix, onCode }) {
  const toast = useToast()
  useEffect(() => {
    if (!open) return
    const h = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  const handle = (raw) => {
    const t = String(raw).trim()
    if (!t.startsWith(prefix)) { toast(tx("This QR code is not a BookCraft code")); return false }
    onClose()
    onCode(t)
  }
  const node = isNative()
    ? <Scanner qr onCode={handle} onClose={onClose} />
    : (
      <div className="qr-scan-overlay">
        <button className="icon-btn" aria-label={tx("Close the scanner")} onClick={onClose}><Icon name="close" /></button>
        <Scanner qr onCode={handle} onClose={onClose} />
      </div>
    )
  return createPortal(node, document.body)
}

// "Scan a QR code" button + scanner, for the places that accept a code.
export function QrScanButton({ prefix, onCode, className = 'btn block', style }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className} style={style} onClick={() => setOpen(true)}><Icon name="scan" size={20} /> {tx("Scan a QR code")}</button>
      <QrScan open={open} onClose={() => setOpen(false)} prefix={prefix} onCode={onCode} />
    </>
  )
}
