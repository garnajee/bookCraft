import { registerPlugin } from '@capacitor/core'
import { isNative } from './platform'
import { getSettings } from './config'
import { getUpdate } from './notifications'

const updater = registerPlugin('AppUpdater')
let state = { phase: 'idle' }
let initialized = false
let committing = false
const attempts = new Set()
export const getUpdaterState = () => state

function receive(next) {
  state = next
  if (['error', 'idle', 'installed'].includes(state.phase)) committing = false
  window.dispatchEvent(new Event('app-update-state'))
  if (state.phase === 'ready') void maybeUpdate()
}

export function canAutoInstall(pathname) {
  return !['/edit', '/add', '/import-export', '/cloud', '/share', '/oauth'].some((path) => pathname.startsWith(path))
}

async function maybeUpdate() {
  if (!isNative() || getSettings().autoAppUpdates === false || document.visibilityState !== 'visible') return
  const update = getUpdate()
  if (!update?.apk) return
  if (state.version === update.version && state.phase === 'ready') {
    if (!committing && canAutoInstall(location.pathname)) {
      committing = true
      try { await updater.install() } catch { receive({ ...state, phase: 'error', error: 'install' }) }
    }
    return
  }
  if (['downloading', 'ready', 'permission', 'confirmation', 'installing'].includes(state.phase)) return
  const key = `${update.repo}:${update.version}`
  if (!attempts.has(key)) {
    attempts.add(key)
    await downloadUpdate(update)
  }
}

async function downloadUpdate(update) {
  try {
    const next = await updater.start({ url: update.apk, version: update.version, sha256: update.apkSha256 || '', size: update.apkSize || 0 })
    receive(next)
  } catch { receive({ phase: 'error', version: update.version, error: 'download' }) }
}

export async function openAppUpdate(update) {
  if (!isNative()) {
    if (update.url) window.open(update.url, '_blank', 'noopener')
    return
  }
  if (!update.apk) return
  if (state.version === update.version && ['ready', 'permission', 'confirmation'].includes(state.phase)) {
    try { await updater.install() } catch { receive({ ...state, phase: 'error', error: 'install' }) }
  } else if (!['downloading', 'installing'].includes(state.phase)) await downloadUpdate(update)
}

export async function startAppUpdater() {
  if (initialized || !isNative()) return
  initialized = true
  try {
    await updater.addListener('state', receive)
    receive(await updater.getState())
    window.addEventListener('update-available', () => void maybeUpdate())
    window.addEventListener('settings', () => void maybeUpdate())
    document.addEventListener('visibilitychange', () => void maybeUpdate())
    void maybeUpdate()
  } catch { /* Older native shell: use the next APK to enable integrated updates. */ }
}

export const checkAutoInstall = () => { void maybeUpdate() }
