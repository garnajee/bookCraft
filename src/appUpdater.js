import { registerPlugin } from '@capacitor/core'
import { isNative } from './platform'
import { getUpdate } from './notifications'
import { createUpdateFlow, safeUpdatePath } from './updateFlow'

const updater = registerPlugin('AppUpdater')
let initialized = false
const flow = createUpdateFlow({ plugin: updater, getUpdate,
  onState: () => window.dispatchEvent(new Event('app-update-state')),
  canContinue: () => document.visibilityState === 'visible' && safeUpdatePath(location.pathname),
})
export const getUpdaterState = flow.getState

export async function openAppUpdate(update) {
  if (!isNative()) {
    if (update.url) window.open(update.url, '_blank', 'noopener')
    return
  }
  await flow.open(update)
}

export async function startAppUpdater() {
  if (initialized || !isNative()) return
  initialized = true
  try {
    await updater.addListener('state', flow.receive)
    flow.receive(await updater.getState())
    document.addEventListener('visibilitychange', () => void flow.resume())
  } catch { /* Older native shell: the next APK enables integrated updates. */ }
}

export const resumeRequestedUpdate = () => { if (isNative()) void flow.resume() }
