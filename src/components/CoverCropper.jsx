import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import { pushBackHandler } from '../platform'
import { compressImage } from '../covers'
import { tx } from '../i18n'

// Cover photo cropping, like apps that scan paper pages to PDF:
// automatic detection of the 4 corners, draggable corners with a magnifier, then perspective correction.

const MAX_SRC = 1600 // working size of the photo
const DETECT = 320 // size of the analysis image

// ---------- Corner detection ----------
function otsu(hist, total) {
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0, wB = 0, best = 0, th = 0
  for (let i = 0; i < 256; i++) {
    wB += hist[i]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += i * hist[i]
    const mB = sumB / wB, mF = (sum - sumB) / wF
    const v = wB * wF * (mB - mF) ** 2
    if (v > best) { best = v; th = i }
  }
  return th
}

export function detectCorners(src) {
  const k = Math.min(1, DETECT / Math.max(src.width, src.height))
  const w = Math.max(8, Math.round(src.width * k)), h = Math.max(8, Math.round(src.height * k))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d', { willReadFrequently: true })
  g.filter = 'blur(1.5px)'
  g.drawImage(src, 0, 0, w, h)
  const px = g.getImageData(0, 0, w, h).data
  // Background colour: median of the border pixels.
  const border = []
  for (let x = 0; x < w; x++) for (const y of [0, 1, h - 2, h - 1]) border.push((y * w + x) * 4)
  for (let y = 0; y < h; y++) for (const x of [0, 1, w - 2, w - 1]) border.push((y * w + x) * 4)
  const med = [0, 1, 2].map((ch) => border.map((i) => px[i + ch]).sort((a, b) => a - b)[border.length >> 1])
  // Distance to the background + edges, automatic threshold (Otsu).
  const d = new Uint8ClampedArray(w * h)
  const hist = new Array(256).fill(0)
  for (let i = 0; i < w * h; i++) {
    const r = px[i * 4] - med[0], gg = px[i * 4 + 1] - med[1], b = px[i * 4 + 2] - med[2]
    const v = Math.min(255, Math.sqrt(r * r + gg * gg + b * b) * 1.2)
    d[i] = v
    hist[d[i]]++
  }
  const th = Math.max(18, otsu(hist, w * h))
  // Largest connected area above the threshold.
  const lab = new Int32Array(w * h).fill(-1)
  let bestId = -1, bestSize = 0
  const stack = new Int32Array(w * h)
  for (let s = 0, id = 0; s < w * h; s++) {
    if (d[s] < th || lab[s] !== -1) continue
    let top = 0, size = 0
    stack[top++] = s
    lab[s] = id
    while (top) {
      const p = stack[--top]
      size++
      const x = p % w, y = (p / w) | 0
      if (x > 0 && lab[p - 1] === -1 && d[p - 1] >= th) { lab[p - 1] = id; stack[top++] = p - 1 }
      if (x < w - 1 && lab[p + 1] === -1 && d[p + 1] >= th) { lab[p + 1] = id; stack[top++] = p + 1 }
      if (y > 0 && lab[p - w] === -1 && d[p - w] >= th) { lab[p - w] = id; stack[top++] = p - w }
      if (y < h - 1 && lab[p + w] === -1 && d[p + w] >= th) { lab[p + w] = id; stack[top++] = p + w }
    }
    if (size > bestSize) { bestSize = size; bestId = id }
    id++
  }
  const fallback = () => [[0.08, 0.06], [0.92, 0.06], [0.92, 0.94], [0.08, 0.94]].map(([x, y]) => [x * src.width, y * src.height])
  if (bestId < 0 || bestSize < w * h * 0.08 || bestSize > w * h * 0.97) return fallback()
  // Corners = extreme points along the diagonals.
  let tl = [0, 0, Infinity], tr = [0, 0, -Infinity], br = [0, 0, -Infinity], bl = [0, 0, Infinity]
  for (let p = 0; p < w * h; p++) {
    if (lab[p] !== bestId) continue
    const x = p % w, y = (p / w) | 0
    if (x + y < tl[2]) tl = [x, y, x + y]
    if (x + y > br[2]) br = [x, y, x + y]
    if (x - y > tr[2]) tr = [x, y, x - y]
    if (x - y < bl[2]) bl = [x, y, x - y]
  }
  const quad = [tl, tr, br, bl].map(([x, y]) => [(x + 0.5) / k, (y + 0.5) / k])
  // Shape too flat: doubtful detection.
  const area = Math.abs(quad.reduce((a, [x, y], i) => { const [x2, y2] = quad[(i + 1) % 4]; return a + x * y2 - x2 * y }, 0)) / 2
  if (area < src.width * src.height * 0.06) return fallback()
  return quad
}

// ---------- Redressement (homographie) ----------
function solve(A, b) {
  const n = b.length
  for (let i = 0; i < n; i++) {
    let m = i
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]];
    [b[i], b[m]] = [b[m], b[i]]
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i]
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]
      b[r] -= f * b[i]
    }
  }
  const x = new Array(n)
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i] }
  return x
}
function homography(dst, src) {
  const A = [], b = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = src[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v)
  }
  return solve(A, b)
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

export function warp(srcCanvas, quad) {
  let ow = (dist(quad[0], quad[1]) + dist(quad[3], quad[2])) / 2
  let oh = (dist(quad[0], quad[3]) + dist(quad[1], quad[2])) / 2
  const k = Math.min(1, 900 / Math.max(ow, oh))
  ow = Math.max(40, Math.round(ow * k)); oh = Math.max(40, Math.round(oh * k))
  const H = homography([[0, 0], [ow, 0], [ow, oh], [0, oh]], quad)
  const sw = srcCanvas.width, sh = srcCanvas.height
  const sp = srcCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data
  const out = document.createElement('canvas')
  out.width = ow; out.height = oh
  const og = out.getContext('2d')
  const img = og.createImageData(ow, oh)
  const dp = img.data
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const den = H[6] * x + H[7] * y + 1
      const u = (H[0] * x + H[1] * y + H[2]) / den
      const v = (H[3] * x + H[4] * y + H[5]) / den
      const x0 = Math.max(0, Math.min(sw - 2, u | 0)), y0 = Math.max(0, Math.min(sh - 2, v | 0))
      const fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0))
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4
      const o = (y * ow + x) * 4
      for (let ch = 0; ch < 3; ch++) {
        dp[o + ch] = (sp[i00 + ch] * (1 - fx) + sp[i10 + ch] * fx) * (1 - fy) + (sp[i01 + ch] * (1 - fx) + sp[i11 + ch] * fx) * fy
      }
      dp[o + 3] = 255
    }
  }
  og.putImageData(img, 0, 0)
  return out
}

// ---------- Interface ----------
export default function CoverCropper({ file, onDone, onCancel }) {
  const stage = useRef(null)
  const photo = useRef(null)
  const loupe = useRef(null)
  const [src, setSrc] = useState(null) // canvas source
  const [quad, setQuad] = useState(null)
  const [view, setView] = useState({ x: 0, y: 0, k: 1 })
  const [drag, setDrag] = useState(-1)
  const [busy, setBusy] = useState(false)

  useEffect(() => pushBackHandler(() => onCancel()), [onCancel])

  // Load the photo (EXIF orientation respected), reduced to the working size.
  useEffect(() => {
    let alive = true
    ;(async () => {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file))
      const k = Math.min(1, MAX_SRC / Math.max(bmp.width, bmp.height))
      const c = document.createElement('canvas')
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
      bmp.close?.()
      if (!alive) return
      setSrc(c)
      setQuad(detectCorners(c))
    })()
    return () => { alive = false }
  }, [file])

  // Fit the photo to the screen.
  useEffect(() => {
    if (!src || !stage.current) return
    const fit = () => {
      const r = stage.current.getBoundingClientRect()
      const k = Math.min((r.width - 40) / src.width, (r.height - 40) / src.height)
      setView({ k, x: (r.width - src.width * k) / 2, y: (r.height - src.height * k) / 2 })
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [src])

  useEffect(() => {
    if (!src || !photo.current) return
    const c = photo.current
    c.width = Math.round(src.width * view.k); c.height = Math.round(src.height * view.k)
    c.style.left = `${view.x}px`; c.style.top = `${view.y}px`
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height)
  }, [src, view])

  const toScreen = ([x, y]) => [view.x + x * view.k, view.y + y * view.k]
  const move = (e) => {
    if (drag < 0) return
    const r = stage.current.getBoundingClientRect()
    const x = Math.max(0, Math.min(src.width, (e.clientX - r.left - view.x) / view.k))
    const y = Math.max(0, Math.min(src.height, (e.clientY - r.top - view.y) / view.k))
    const q = quad.slice()
    q[drag] = [x, y]
    setQuad(q)
    // Magnifier: enlarged area around the corner.
    const L = loupe.current
    if (L) {
      const lg = L.getContext('2d')
      L.width = L.height = 110
      lg.fillStyle = '#000'; lg.fillRect(0, 0, 110, 110)
      const z = 3 * view.k
      lg.drawImage(src, x - 55 / z, y - 55 / z, 110 / z, 110 / z, 0, 0, 110, 110)
      lg.strokeStyle = '#3e7bfa'; lg.lineWidth = 2
      lg.beginPath(); lg.moveTo(55, 40); lg.lineTo(55, 70); lg.moveTo(40, 55); lg.lineTo(70, 55); lg.stroke()
    }
  }

  const rotate = () => {
    const c = document.createElement('canvas')
    c.width = src.height; c.height = src.width
    const g = c.getContext('2d')
    g.translate(c.width, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0)
    setSrc(c)
    setQuad(detectCorners(c))
  }

  const done = async () => {
    setBusy(true)
    await new Promise((r) => setTimeout(r, 30))
    const out = warp(src, quad)
    const blob = await new Promise((r) => out.toBlob(r, 'image/png'))
    const small = await compressImage(blob, 360)
    const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(small) })
    onDone(url)
  }

  const pts = quad?.map(toScreen)
  const dragged = drag >= 0 && pts ? pts[drag] : null
  return createPortal(
    <div className="crop-screen">
      <div className="crop-hint">{drag >= 0 ? tx("Place the corner exactly on the corner of the book") : tx("Corners detected automatically: move them if needed")}</div>
      <div className="crop-stage" ref={stage} onPointerMove={move} onPointerUp={() => setDrag(-1)} onPointerCancel={() => setDrag(-1)}>
        {!src && <div className="spinner" style={{ marginTop: '40vh' }} />}
        <canvas className="photo" ref={photo} />
        {pts && (
          <svg>
            <path d={`M0 0H9999V9999H0Z M${pts.map((p) => p.join(' ')).join(' L')} Z`} fill="rgba(0,0,0,.45)" fillRule="evenodd" />
            <polygon points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#3e7bfa" strokeWidth="2.5" />
            {pts.map((p, i) => (
              <circle key={i} className="crop-handle" cx={p[0]} cy={p[1]} r={drag === i ? 20 : 16}
                onPointerDown={(e) => { e.currentTarget.ownerSVGElement.parentElement.setPointerCapture?.(e.pointerId); setDrag(i); move(e) }} />
            ))}
          </svg>
        )}
        {dragged && <canvas className="crop-loupe" ref={loupe} style={{ left: Math.max(4, dragged[0] - 55), top: Math.max(4, dragged[1] - 150) }} />}
      </div>
      <div className="crop-bar">
        <button onClick={onCancel}><Icon name="close" />{tx("Cancel")}</button>
        <button onClick={() => src && setQuad(detectCorners(src))}><Icon name="bolt" />{tx("Auto")}</button>
        <button onClick={() => src && setQuad([[0, 0], [src.width, 0], [src.width, src.height], [0, src.height]])}><Icon name="image" />{tx("Full")}</button>
        <button onClick={() => src && rotate()}><Icon name="refresh" />{tx("Rotate")}</button>
        <button className="primary" disabled={!quad || busy} onClick={done}><Icon name="check" size={20} />{busy ? '…' : tx("Apply")}</button>
      </div>
    </div>,
    document.body,
  )
}
