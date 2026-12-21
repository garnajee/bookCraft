// Copie index.html dans chaque route pour que le site fonctionne en fichiers statiques.
import { copyFileSync, mkdirSync } from 'node:fs'
const routes = ['tendances', 'livre', 'edition', 'ajouter', 'echanges', 'reglages', 'partage', 'cloud', 'oauth', 'notifications']
for (const r of routes) {
  mkdirSync(`dist/${r}`, { recursive: true })
  copyFileSync('dist/index.html', `dist/${r}/index.html`)
}
console.log('Routes statiques :', routes.join(', '))
