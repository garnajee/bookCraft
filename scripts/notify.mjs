#!/usr/bin/env node
// Sends notifications to users of the BookCraft app.
//
// Messages are added to public/notifications.json (on GitHub or locally), each one signed with
// a private key that never leaves your computer. The app only keeps messages with a valid signature.
//
//   node scripts/notify.mjs init                         creates the key pair and scripts/notify.env
//   node scripts/notify.mjs send "Title" "Message"       sends a message
//        [--link https://…|/settings] [--id my-id] [--min 1.0.0] [--max 1.9.9]
//   node scripts/notify.mjs list                         lists published messages
//   node scripts/notify.mjs remove <id>                  removes a message (devices that already received it keep it)
//
// Settings (scripts/notify.env or environment variables):
//   NOTIFY_PRIVATE_KEY_FILE  path of the private key (default scripts/notify-private.pem)
//   GITHUB_TOKEN             fine-grained GitHub token with Contents: Read and write on the repository
//   GITHUB_REPO              account/repo
//   GITHUB_BRANCH            branch (default main)
//   NOTIFY_PATH              path of the file in the repository (default public/notifications.json)
// Without GITHUB_TOKEN/GITHUB_REPO, the local NOTIFY_PATH file is modified (deploy it afterwards, e.g. Docker).
import { generateKeyPairSync, createPrivateKey, sign } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const ENV_FILE = resolve(HERE, 'notify.env')

function loadEnv() {
  const env = {}
  if (existsSync(ENV_FILE)) {
    for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(NOTIFY_|GITHUB_)/.test(k))) }
}
const env = loadEnv()
const KEY_FILE = resolve(ROOT, env.NOTIFY_PRIVATE_KEY_FILE || 'scripts/notify-private.pem')
const PATH = env.NOTIFY_PATH || 'public/notifications.json'
const BRANCH = env.GITHUB_BRANCH || 'main'
const remote = !!(env.GITHUB_TOKEN && env.GITHUB_REPO)

// Same signed text as in the app (src/notifications.js: signedText).
const signedText = (it) => [it.id, it.date, it.title, it.body, it.link, it.minVersion, it.maxVersion].map((x) => x || '').join('\n')

function die(msg) { console.error(`Error: ${msg}`); process.exit(1) }

function args(list) {
  const out = { _: [] }
  for (let i = 0; i < list.length; i++) {
    if (list[i].startsWith('--')) out[list[i].slice(2)] = list[++i]
    else out._.push(list[i])
  }
  return out
}

// ---------- Reading / writing the file ----------
const gh = (path, opts = {}) => fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/${path}`, {
  ...opts,
  headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
})

async function readFeed() {
  if (remote) {
    const r = await gh(`contents/${PATH}?ref=${BRANCH}`)
    if (r.status === 404) return { feed: { items: [] }, sha: null }
    if (!r.ok) die(`GitHub answered ${r.status} : ${await r.text()}`)
    const j = await r.json()
    return { feed: JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')), sha: j.sha }
  }
  const file = resolve(ROOT, PATH)
  return { feed: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { items: [] }, sha: null }
}

async function writeFeed(feed, sha, message) {
  const text = JSON.stringify(feed, null, 2) + '\n'
  if (remote) {
    const r = await gh(`contents/${PATH}`, {
      method: 'PUT',
      body: JSON.stringify({ message, branch: BRANCH, content: Buffer.from(text).toString('base64'), ...(sha ? { sha } : {}) }),
    })
    if (!r.ok) die(`publication refused by GitHub (${r.status}) : ${await r.text()}`)
    console.log(`Published on GitHub: ${env.GITHUB_REPO}/${PATH} (${BRANCH})`)
  } else {
    writeFileSync(resolve(ROOT, PATH), text)
    console.log(`Local file updated: ${PATH} (to deploy)`)
  }
}

// ---------- Commandes ----------
const [cmd, ...rest] = process.argv.slice(2)
const a = args(rest)

if (cmd === 'init') {
  if (existsSync(KEY_FILE)) die(`the key ${KEY_FILE} already exists (delete it to create a new one).`)
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  writeFileSync(KEY_FILE, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  if (!existsSync(ENV_FILE)) {
    writeFileSync(ENV_FILE, [
      '# Secrets: never publish this file (it is in .gitignore).',
      'NOTIFY_PRIVATE_KEY_FILE=scripts/notify-private.pem',
      'GITHUB_TOKEN=',
      'GITHUB_REPO=account/repo',
      'GITHUB_BRANCH=main',
      'NOTIFY_PATH=public/notifications.json',
      '',
    ].join('\n'), { mode: 0o600 })
  }
  console.log(`Private key created: ${KEY_FILE} (keep it secret, back it up).`)
  console.log('\nPublic key to put in app/.env, then rebuild the app (and in the Docker .env):\n')
  console.log(`VITE_NOTIFY_PUBLIC_KEY=${pub}`)
  console.log(`NOTIFY_PUBLIC_KEY=${pub}\n`)
  console.log(`Then fill in GITHUB_TOKEN and GITHUB_REPO in ${ENV_FILE}.`)
} else if (cmd === 'send') {
  const [title, body = ''] = a._
  if (!title) die('usage: send "Title" "Message" [--link …] [--id …] [--min …] [--max …]')
  if (!existsSync(KEY_FILE)) die('no private key: run “node scripts/notify.mjs init” first.')
  const key = createPrivateKey(readFileSync(KEY_FILE))
  const { feed, sha } = await readFeed()
  const date = new Date().toISOString().slice(0, 10)
  const id = a.id || `${date}-${Math.random().toString(36).slice(2, 8)}`
  if ((feed.items || []).some((i) => i.id === id)) die(`the id ${id} already exists.`)
  const item = { id, date, title, body, ...(a.link ? { link: a.link } : {}), ...(a.min ? { minVersion: a.min } : {}), ...(a.max ? { maxVersion: a.max } : {}) }
  item.sig = sign('sha256', Buffer.from(signedText(item)), { key, dsaEncoding: 'ieee-p1363' }).toString('base64')
  feed.items = [item, ...(feed.items || [])].slice(0, 50)
  await writeFeed(feed, sha, `Notification : ${title}`)
  console.log(`Message “${title}” sent (id ${id}). Apps will receive it at their next check (within 3 h, or when opened).`)
} else if (cmd === 'list') {
  const { feed } = await readFeed()
  if (!feed.items?.length) console.log('No published message.')
  for (const i of feed.items || []) console.log(`${i.date}  ${i.id}  ${i.title}${i.sig ? '' : '  (NOT SIGNED)'}`)
} else if (cmd === 'remove') {
  const id = a._[0]
  if (!id) die('usage : remove <id>')
  const { feed, sha } = await readFeed()
  const before = feed.items?.length || 0
  feed.items = (feed.items || []).filter((i) => i.id !== id)
  if (feed.items.length === before) die(`no message ${id}.`)
  await writeFeed(feed, sha, `Notification removed: ${id}`)
} else {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
}
