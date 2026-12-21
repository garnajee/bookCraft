import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cleanIsbn, isValidIsbn, to13 } from '../isbn'
import { isNative } from '../platform'
import Icon from './Icon'

// Lecture des codes-barres, la plus rapide possible :
//  - app Android : lecteur natif Google ML Kit (caméra native, ~30 analyses par seconde) ;
//  - navigateur : détecteur intégré (Chrome) sinon ZXing-C++ compilé en WebAssembly ;
//    seule la bande centrale de l'image est analysée, à chaque nouvelle image de la caméra.
// Un code est confirmé après 2 lectures identiques consécutives (quelques dizaines de millisecondes),
// en plus de la clé de contrôle de l'ISBN : rapide, sans fausse lecture.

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

// Décodeur pour une image (ImageData ou canvas).
async function makeDecoder() {
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats()
      const formats = FORMATS.filter((f) => supported.includes(f))
      if (formats.length) {
        const det = new window.BarcodeDetector({ formats })
        return async (canvas) => (await det.detect(canvas)).map((c) => c.rawValue)
      }
    } catch { /* repli WebAssembly */ }
  }
  const z = await zxingWasm()
  const opts = { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: false, tryRotate: false, tryInvert: false, tryDownscale: true, maxNumberOfSymbols: 1 }
  return async (canvas) => {
    const img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height)
    return (await z.readBarcodes(img, opts)).filter((r) => r.isValid).map((r) => r.text)
  }
}
// Préchargement : le lecteur est prêt avant même l'ouverture de la caméra.
export const preloadScanner = () => { if (!('BarcodeDetector' in window) && !isNative()) zxingWasm().catch(() => {}) }

// Décode un code-barres sur une photo (essais approfondis : rotation, inversion, réduction).
export async function decodePhoto(file) {
  const z = await zxingWasm()
  const res = await z.readBarcodes(file, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 4 })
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

export default function Scanner(props) {
  return isNative() ? <NativeScanner {...props} /> : <WebScanner {...props} />
}

// ---------- Android : ML Kit natif, caméra derrière la page ----------
function NativeScanner({ onIsbn, paused, onClose, footer }) {
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const found = useConfirm(onIsbn, pausedRef)
  const [msg, setMsg] = useState('Placez le code-barres dans le cadre')

  useEffect(() => {
    if (paused) return
    let cancelled = false
    let api
    ;(async () => {
      const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning')
      api = BarcodeScanner
      const perm = await BarcodeScanner.requestPermissions()
      if (perm.camera !== 'granted' && perm.camera !== 'limited') { setMsg('Accès à la caméra refusé'); return }
      if (cancelled) return
      document.documentElement.classList.add('native-scan')
      await BarcodeScanner.addListener('barcodesScanned', (e) => { for (const b of e.barcodes) found(b.rawValue || b.displayValue) })
      await BarcodeScanner.startScan({ formats: [BarcodeFormat.Ean13, BarcodeFormat.Ean8, BarcodeFormat.UpcA, BarcodeFormat.UpcE] })
      if (cancelled) { BarcodeScanner.stopScan(); BarcodeScanner.removeAllListeners() }
    })().catch((e) => setMsg(`Caméra indisponible : ${e.message}`))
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
        <button className="icon-btn" aria-label="Fermer le scanner" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="ns-frame"><div className="laser" /></div>
      <div className="ns-msg">{msg}</div>
      {footer && <div className="ns-footer">{footer}</div>}
    </div>,
    document.body,
  )
}

// ---------- Navigateur ----------
function WebScanner({ onIsbn, paused }) {
  const video = useRef(null)
  const [msg, setMsg] = useState('Ouverture de la caméra…')
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const found = useConfirm(onIsbn, pausedRef)

  useEffect(() => {
    let cancelled = false
    let stream
    let handle
    ;(async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMsg(window.isSecureContext ? 'Caméra non prise en charge : utilisez « Photo »' : 'La caméra exige une adresse https:// : utilisez « Photo »')
        return
      }
      const decoderP = makeDecoder() // préparé en parallèle de l'ouverture de la caméra
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, focusMode: { ideal: 'continuous' } }, audio: false,
        })
      } catch (e) {
        if (!cancelled) setMsg(e.name === 'NotAllowedError' ? 'Accès à la caméra refusé' : 'Caméra indisponible : utilisez « Photo » ou l’ISBN')
        return
      }
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
      const v = video.current
      v.srcObject = stream
      try { await v.play() } catch { /* autoplay prend le relais */ }
      const decode = await decoderP
      setMsg('Placez le code-barres dans le cadre')
      // Bande centrale (là où est le cadre), réduite à 960 px de large au plus.
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      let busy = false
      const tick = async () => {
        if (cancelled) return
        if (!busy && !pausedRef.current && v.readyState >= 2 && v.videoWidth) {
          busy = true
          const sw = v.videoWidth * 0.8
          const sh = v.videoHeight * 0.45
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
      <div className="frame" />
      <div className="laser" />
      <div className="msg">{msg}</div>
    </div>
  )
}
