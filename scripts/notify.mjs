#!/usr/bin/env node
// Envoi de notifications aux utilisateurs de l'app Bibliothèque.
//
// Les messages sont ajoutés au fichier public/notifications.json (sur GitHub ou en local), chacun signé avec
// une clé privée qui ne quitte pas votre ordinateur. L'app ne retient que les messages dont la signature est valide.
//
//   node scripts/notify.mjs init                         crée la paire de clés et scripts/notify.env
//   node scripts/notify.mjs send "Titre" "Message"       envoie un message
//        [--link https://…|/reglages] [--id mon-id] [--min 1.0.0] [--max 1.9.9]
//   node scripts/notify.mjs list                         liste les messages publiés
//   node scripts/notify.mjs remove <id>                  retire un message (ne l'efface pas des appareils qui l'ont déjà reçu)
//
// Réglages (scripts/notify.env ou variables d'environnement) :
//   NOTIFY_PRIVATE_KEY_FILE  chemin de la clé privée (défaut scripts/notify-private.pem)
//   GITHUB_TOKEN             jeton GitHub « fine-grained » avec le droit Contents: Read and write sur le dépôt
//   GITHUB_REPO              compte/depot
//   GITHUB_BRANCH            branche (défaut main)
//   NOTIFY_PATH              chemin du fichier dans le dépôt (défaut public/notifications.json)
// Sans GITHUB_TOKEN/GITHUB_REPO, le fichier local NOTIFY_PATH est modifié (à déployer ensuite, ex. Docker).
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

// Même texte signé que dans l'app (src/notifications.js : signedText).
const signedText = (it) => [it.id, it.date, it.title, it.body, it.link, it.minVersion, it.maxVersion].map((x) => x || '').join('\n')

function die(msg) { console.error(`Erreur : ${msg}`); process.exit(1) }

function args(list) {
  const out = { _: [] }
  for (let i = 0; i < list.length; i++) {
    if (list[i].startsWith('--')) out[list[i].slice(2)] = list[++i]
    else out._.push(list[i])
  }
  return out
}

// ---------- Lecture / écriture du fichier ----------
const gh = (path, opts = {}) => fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/${path}`, {
  ...opts,
  headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
})

async function readFeed() {
  if (remote) {
    const r = await gh(`contents/${PATH}?ref=${BRANCH}`)
    if (r.status === 404) return { feed: { items: [] }, sha: null }
    if (!r.ok) die(`GitHub a répondu ${r.status} : ${await r.text()}`)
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
    if (!r.ok) die(`publication refusée par GitHub (${r.status}) : ${await r.text()}`)
    console.log(`Publié sur GitHub : ${env.GITHUB_REPO}/${PATH} (${BRANCH})`)
  } else {
    writeFileSync(resolve(ROOT, PATH), text)
    console.log(`Fichier local mis à jour : ${PATH} (à déployer)`)
  }
}

// ---------- Commandes ----------
const [cmd, ...rest] = process.argv.slice(2)
const a = args(rest)

if (cmd === 'init') {
  if (existsSync(KEY_FILE)) die(`la clé ${KEY_FILE} existe déjà (supprimez-la pour en créer une nouvelle).`)
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  writeFileSync(KEY_FILE, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  if (!existsSync(ENV_FILE)) {
    writeFileSync(ENV_FILE, [
      '# Secrets : ne jamais publier ce fichier (il est dans .gitignore).',
      'NOTIFY_PRIVATE_KEY_FILE=scripts/notify-private.pem',
      'GITHUB_TOKEN=',
      'GITHUB_REPO=compte/depot',
      'GITHUB_BRANCH=main',
      'NOTIFY_PATH=public/notifications.json',
      '',
    ].join('\n'), { mode: 0o600 })
  }
  console.log(`Clé privée créée : ${KEY_FILE} (gardez-la secrète, sauvegardez-la).`)
  console.log('\nClé publique à mettre dans app/.env puis reconstruire l’app (et dans le .env Docker) :\n')
  console.log(`VITE_NOTIFY_PUBLIC_KEY=${pub}`)
  console.log(`NOTIFY_PUBLIC_KEY=${pub}\n`)
  console.log(`Renseignez ensuite GITHUB_TOKEN et GITHUB_REPO dans ${ENV_FILE}.`)
} else if (cmd === 'send') {
  const [title, body = ''] = a._
  if (!title) die('usage : send "Titre" "Message" [--link …] [--id …] [--min …] [--max …]')
  if (!existsSync(KEY_FILE)) die('aucune clé privée : lancez d’abord « node scripts/notify.mjs init ».')
  const key = createPrivateKey(readFileSync(KEY_FILE))
  const { feed, sha } = await readFeed()
  const date = new Date().toISOString().slice(0, 10)
  const id = a.id || `${date}-${Math.random().toString(36).slice(2, 8)}`
  if ((feed.items || []).some((i) => i.id === id)) die(`l’identifiant ${id} existe déjà.`)
  const item = { id, date, title, body, ...(a.link ? { link: a.link } : {}), ...(a.min ? { minVersion: a.min } : {}), ...(a.max ? { maxVersion: a.max } : {}) }
  item.sig = sign('sha256', Buffer.from(signedText(item)), { key, dsaEncoding: 'ieee-p1363' }).toString('base64')
  feed.items = [item, ...(feed.items || [])].slice(0, 50)
  await writeFeed(feed, sha, `Notification : ${title}`)
  console.log(`Message « ${title} » envoyé (id ${id}). Les apps le recevront à leur prochaine vérification (au plus 3 h, ou à l’ouverture).`)
} else if (cmd === 'list') {
  const { feed } = await readFeed()
  if (!feed.items?.length) console.log('Aucun message publié.')
  for (const i of feed.items || []) console.log(`${i.date}  ${i.id}  ${i.title}${i.sig ? '' : '  (NON SIGNÉ)'}`)
} else if (cmd === 'remove') {
  const id = a._[0]
  if (!id) die('usage : remove <id>')
  const { feed, sha } = await readFeed()
  const before = feed.items?.length || 0
  feed.items = (feed.items || []).filter((i) => i.id !== id)
  if (feed.items.length === before) die(`aucun message ${id}.`)
  await writeFeed(feed, sha, `Notification retirée : ${id}`)
} else {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 19).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
}
