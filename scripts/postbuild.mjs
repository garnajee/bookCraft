// Copies index.html into each route so the site works as static files.
import { copyFileSync, mkdirSync } from 'node:fs'
const routes = ['trending', 'book', 'edit', 'add', 'import-export', 'settings', 'share', 'cloud', 'oauth', 'notifications']
for (const r of routes) {
  mkdirSync(`dist/${r}`, { recursive: true })
  copyFileSync('dist/index.html', `dist/${r}/index.html`)
}
console.log('Static routes:', routes.join(', '))
