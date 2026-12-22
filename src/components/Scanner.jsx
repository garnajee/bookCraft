import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cleanIsbn, isValidIsbn, to13 } from '../isbn'
import { isNative } from '../platform'
import Icon from './Icon'
import { tx } from '../i18n'

// Barcode reading, as fast as possible:
//  - Android app: native Google ML Kit reader (native camera, ~30 analyses per second);
//  - browser: built-in detector (Chrome), otherwise ZXing-C++ compiled to WebAssembly;
//    only the central band of the image is analysed, on every new camera frame.
// A code is confirmed after 2 identical consecutive reads (a few tens of milliseconds),
// on top of the ISBN check digit: fast, with no false reads.

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']
const CONFIRM_READS = 2
const CONFIRM_MS = 1200

let wasmReady
async function zxingWasm() {
  wasmReady ||= (async () => {
    const mod = await import('zxing-wasm/reader')
    const wasmUrl = (await import('zxing-wasm/reader/zxing_reader.wasm?url')).default
    mod.prepareZXingModule({ overrides: { locateFile: (p, prefix) => (p.endsWith('.wasm') ? wasmUrl : prefix + p) }, fireImmediately: true })
    return mod
  })()
  return wasmReady
}

// Decoder for an image (ImageData or canvas).
async function makeDecoder(qr) {
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats()
      const formats = (qr ? ['qr_code'] : FORMATS).filter((f) => supported.includes(f))
      if (formats.length) {
        const det = new window.BarcodeDetector({ formats })
        return async (canvas) => (await det.detect(canvas)).map((c) => c.rawValue)
      }
    } catch { /* repli WebAssembly */ }
  }
  const z = await zxingWasm()
  const opts = { formats: qr ? ['QRCode'] : ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: false, tryRotate: false, tryInvert: false, tryDownscale: true, maxNumberOfSymbols: 1 }
  return async (canvas) => {
    const img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height)
    return (await z.readBarcodes(img, opts)).filter((r) => r.isValid).map((r) => r.text)
  }
}
// Preload: the reader is ready even before the camera opens.
export const preloadScanner = () => { if (!('BarcodeDetector' in window) && !isNative()) zxingWasm().catch(() => {}) }

// Decodes a barcode from a photo (thorough attempts: rotation, inversion, downscaling).
// Big photos are downscaled first (speed and memory); with several barcodes, the ISBN found most often wins.
const PHOTO_MAX = 1800
async function photoData(file) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, PHOTO_MAX / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close?.()
  return ctx.getImageData(0, 0, c.width, c.height)
}
export async function decodePhoto(file) {
  const z = await zxingWasm()
  const img = await photoData(file).catch(() => file)
  const res = await z.readBarcodes(img, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 4 })
  const counts = new Map()
  for (const r of res) {
    const c = cleanIsbn(r.text)
    if (r.isValid && isValidIsbn(c)) counts.set(to13(c), (counts.get(to13(c)) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null
}

function useConfirm(onIsbn, pausedRef) {
  const last = useRef({ code: '', t: 0 })
  const votes = useRef({ code: '', n: 0, t: 0 })
  const cb = useRef(onIsbn)
  cb.current = onIsbn
  return (raw) => {
    const c = cleanIsbn(raw)
    if (!isValidIsbn(c) || pausedRef.current) return
    const isbn = to13(c)
    const t = Date.now()
    if (last.current.code === isbn && t - last.current.t < 3000) return
    const v = votes.current
    if (v.code === isbn && t - v.t < CONFIRM_MS) { v.n++; v.t = t } else votes.current = { code: isbn, n: 1, t }
    if (votes.current.n < CONFIRM_READS) return
    votes.current = { code: '', n: 0, t: 0 }
    last.current = { code: isbn, t }
    cb.current(isbn)
  }
}

// QR mode: the first QR text is handed over as is (the caller validates it).
function useQrOnce(onCode, pausedRef) {
  const cb = useRef(onCode)
  cb.current = onCode
  const done = useRef(false)
  return (raw) => {
    if (!raw || done.current || pausedRef.current) return
    done.current = true
    // The caller returns false to reject the code: scanning resumes after a short pause.
    if (cb.current(raw) === false) setTimeout(() => { done.current = false }, 1500)
  }
}

// Props: onIsbn(isbn) for books, or qr + onCode(text) to read a QR code.
export default function Scanner(props) {
  return isNative() ? <NativeScanner {...props} /> : <WebScanner {...props} />
}

// ---------- Android: native ML Kit, camera behind the page ----------
function NativeScanner({ onIsbn, qr, onCode, paused, onClose, footer }) {
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const foundIsbn = useConfirm(onIsbn, pausedRef)
  const foundQr = useQrOnce(onCode, pausedRef)
  const found = qr ? foundQr : foundIsbn
  const [msg, setMsg] = useState(qr ? tx("Place the QR code inside the frame") : tx("Place the barcode inside the frame"))

  useEffect(() => {
    if (paused) return
    let cancelled = false
    let api
    ;(async () => {
      const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning')
      api = BarcodeScanner
      const perm = await BarcodeScanner.requestPermissions()
      if (perm.camera !== 'granted' && perm.camera !== 'limited') { setMsg(tx("Camera access denied")); return }
      if (cancelled) return
      document.documentElement.classList.add('native-scan')
      await BarcodeScanner.addListener('barcodesScanned', (e) => { for (const b of e.barcodes) found(b.rawValue || b.displayValue) })
      await BarcodeScanner.startScan({ formats: qr ? [BarcodeFormat.QrCode] : [BarcodeFormat.Ean13, BarcodeFormat.Ean8, BarcodeFormat.UpcA, BarcodeFormat.UpcE] })
      if (cancelled) { BarcodeScanner.stopScan(); BarcodeScanner.removeAllListeners() }
    })().catch((e) => setMsg(tx("Camera unavailable: {0}", [e.message])))
    return () => {
      cancelled = true
      document.documentElement.classList.remove('native-scan')
      api?.removeAllListeners()
      api?.stopScan()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused])

  if (paused) return null
  return createPortal(
    <div className="native-scan-overlay">
      <div className="ns-top">
        <button className="icon-btn" aria-label={tx("Close the scanner")} onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className={`ns-frame${qr ? ' qr' : ''}`}>{!qr && <div className="laser" />}</div>
      <div className="ns-msg">{msg}</div>
      {footer && <div className="ns-footer">{footer}</div>}
    </div>,
    document.body,
  )
}

// ---------- Navigateur ----------
function WebScanner({ onIsbn, qr, onCode, paused }) {
  const video = useRef(null)
  const [msg, setMsg] = useState(tx("Opening the camera…"))
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const foundIsbn = useConfirm(onIsbn, pausedRef)
  const foundQr = useQrOnce(onCode, pausedRef)
  const found = qr ? foundQr : foundIsbn

  useEffect(() => {
    let cancelled = false
    let stream
    let handle
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMsg(window.isSecureContext ? tx("Camera not supported: use “Photo”") : tx("The camera requires an https:// address: use “Photo”"))
        return
      }
      const decoderP = makeDecoder(qr) // prepared while the camera opens
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, focusMode: { ideal: 'continuous' } }, audio: false,
        })
      } catch (e) {
        if (!cancelled) setMsg(e.name === 'NotAllowedError' ? tx("Camera access denied") : tx("Camera unavailable: use “Photo” or the ISBN"))
        return
      }
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
      const v = video.current
      v.srcObject = stream
      try { await v.play() } catch { /* autoplay takes over */ }
      const decode = await decoderP
      setMsg(qr ? tx("Place the QR code inside the frame") : tx("Place the barcode inside the frame"))
      // Central band (where the frame is), reduced to 960 px wide at most.
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      let busy = false
      const tick = async () => {
        if (cancelled) return
        if (!busy && !pausedRef.current && v.readyState >= 2 && v.videoWidth) {
          busy = true
          const sw = qr ? v.videoWidth : v.videoWidth * 0.8
          const sh = qr ? v.videoHeight : v.videoHeight * 0.45
          const k = Math.min(1, 960 / sw)
          canvas.width = Math.round(sw * k)
          canvas.height = Math.round(sh * k)
          ctx.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height)
          try { for (const c of await decode(canvas)) found(c) } catch { /* image suivante */ }
          busy = false
        }
        handle = v.requestVideoFrameCallback ? v.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
      }
      tick()
    })()
    return () => {
      cancelled = true
      if (handle && video.current?.cancelVideoFrameCallback) video.current.cancelVideoFrameCallback(handle)
      else cancelAnimationFrame(handle)
      stream?.getTracks().forEach((t) => t.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="scanner">
      <video ref={video} playsInline muted autoPlay />
      <div className={`frame${qr ? ' qr' : ''}`} />
      {!qr && <div className="laser" />}
      <div className="msg">{msg}</div>
    </div>
  )
}
