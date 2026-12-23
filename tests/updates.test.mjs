import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const values = new Map()
const originals = Object.fromEntries(['localStorage', 'navigator', 'window', 'document'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
const originalFetch = globalThis.fetch
let server, notifications, updater
const settings = (githubRepo) => values.set('biblio.settings', JSON.stringify({ githubRepo }))

before(async () => {
  const globals = {
    localStorage: { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) },
    navigator: { onLine: true, language: 'en-US' }, window: new EventTarget(), document: { documentElement: {}, visibilityState: 'visible' },
  }
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value })
  server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  notifications = await server.ssrLoadModule('/src/notifications.js')
  updater = await server.ssrLoadModule('/src/appUpdater.js')
  const { db } = await server.ssrLoadModule('/src/db.js')
  db.notifications.get = async () => undefined
  db.notifications.put = async () => undefined
})
after(async () => {
  await server?.close()
  globalThis.fetch = originalFetch
  for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete globalThis[key]
  }
})

test('stable releases upgrade prereleases and compare numerical versions correctly', () => {
  assert.equal(notifications.newer('1.2.9', '1.2.9-build.32'), true)
  assert.equal(notifications.newer('1.2.9-build.32', '1.2.9'), false)
  assert.equal(notifications.newer('1.2.10', '1.2.9'), true)
  assert.equal(notifications.newer('v1.2.9+build', '1.2.9'), false)
  assert.equal(notifications.newer('1.2.9-beta.10', '1.2.9-beta.2'), true)
})
test('cached update metadata from another configured source is never used', () => {
  settings('owner/first')
  values.set('biblio.update', JSON.stringify({ repo: 'owner/first', version: '9.0.0', apk: 'https://example.com/update.apk' }))
  assert.ok(notifications.getUpdate())
  settings('owner/second')
  assert.equal(notifications.getUpdate(), null)
})
test('source changes have independent check throttles and retain APK digest/size', async () => {
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    return new Response(JSON.stringify({ tag_name: 'v9.0.1', html_url: 'https://example.com/release', assets: [{ name: 'BookCraft-9.0.1.apk', size: 12300000, digest: 'sha256:example', browser_download_url: 'https://example.com/update.apk' }] }))
  }
  settings('owner/first')
  const first = await notifications.checkGithubRelease()
  assert.equal(first.repo, 'owner/first')
  assert.equal(first.apkSize, 12300000)
  assert.equal(first.apkSha256, 'sha256:example')
  await notifications.checkGithubRelease()
  assert.equal(urls.length, 1)
  settings('owner/second')
  const second = await notifications.checkGithubRelease()
  assert.equal(second.repo, 'owner/second')
  assert.equal(urls.length, 2)
  assert.ok(urls[1].includes('/owner/second/releases/latest'))
})
test('automatic installation waits while editing, importing, or connecting an account', () => {
  for (const path of ['/edit', '/add', '/import-export', '/cloud', '/share', '/oauth']) assert.equal(updater.canAutoInstall(path), false)
  for (const path of ['/', '/book', '/settings', '/trending']) assert.equal(updater.canAutoInstall(path), true)
})
