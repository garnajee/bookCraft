export const safeUpdatePath = (path) => !['/edit', '/add', '/import-export', '/cloud', '/share', '/oauth'].some((prefix) => path.startsWith(prefix))
const key = (update) => update && `${update.repo}:${update.version}:${update.apk}`

// Approval lasts for this app session and this exact release only. Restoring a
// staged APK, receiving a notification or opening the app never grants approval.
export function createUpdateFlow({ plugin, getUpdate, onState, canContinue }) {
  let state = { phase: 'idle' }, approved = null, staged = null, starting = false, committing = false
  function receive(next) {
    state = next
    if (['error', 'idle', 'installed'].includes(state.phase)) { approved = null; committing = false }
    onState(state)
    if (state.phase === 'ready') void resume()
  }
  async function install() {
    if (committing) return
    committing = true
    state = { ...state, phase: 'installing' }
    onState(state)
    try { await plugin.install() } catch { receive({ ...state, phase: 'error', error: 'install' }) }
    finally { committing = false }
  }
  async function resume() {
    const update = getUpdate()
    if (approved && approved === key(update) && state.version === update.version && state.phase === 'ready' && canContinue()) await install()
  }
  async function open(update) {
    if (!update?.apk || starting || ['downloading', 'installing'].includes(state.phase)) return
    approved = key(update)
    if (state.version === update.version && (state.url === update.apk || staged === key(update)) && ['ready', 'permission', 'confirmation'].includes(state.phase)) {
      await install()
      return
    }
    starting = true
    staged = key(update)
    try { receive(await plugin.start({ url: update.apk, version: update.version, sha256: update.apkSha256 || '', size: update.apkSize || 0 })) }
    catch { receive({ phase: 'error', version: update.version, error: 'download' }) }
    finally { starting = false }
  }
  return { receive, resume, open, getState: () => state }
}
