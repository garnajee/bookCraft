import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, readdirSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))

// Writes the build id and the file list into the service worker (public/sw.js) of the output folder.
function swBuildInfo() {
  let outDir
  return {
    name: 'sw-build-info',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir) },
    closeBundle() {
      const sw = join(outDir, 'sw.js')
      if (!existsSync(sw)) return
      const files = []
      const walk = (d, rel) => { for (const f of readdirSync(d)) { const p = join(d, f); const r = rel + '/' + f; statSync(p).isDirectory() ? walk(p, r) : files.push([r, statSync(p).size]) } }
      walk(join(outDir, 'assets'), '/assets')
      files.sort()
      const heavy = (f) => f[0].endsWith('.wasm') || (f[1] > 150e3 && !f[0].startsWith('/assets/index-'))
      const pre = ['/', '/index.html', '/icon.svg', '/manifest.webmanifest', ...files.filter((f) => !heavy(f) && !f[0].endsWith('.map')).map((f) => f[0])]
      const big = files.filter((f) => heavy(f) && !f[0].endsWith('.map')).map((f) => f[0])
      const id = createHash('sha1').update(files.map((f) => f.join(':')).join('|')).digest('hex').slice(0, 10)
      let src = readFileSync(sw, 'utf8')
      src = src.replace(/const BUILD = '.*'/, `const BUILD = '${id}'`).replace(/const PRECACHE = \[\]/, `const PRECACHE = ${JSON.stringify(pre)}`).replace(/const HEAVY = \[\]/, `const HEAVY = ${JSON.stringify(big)}`)
      writeFileSync(sw, src)
    },
  }
}

export default defineConfig({
  base: '/',
  plugins: [react(), swBuildInfo()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    proxy: {
      '/bookfinder-proxy/': {
        target: 'https://www.bookfinder.com', changeOrigin: true,
        rewrite: (path) => path.replace(/^\/bookfinder-proxy/, ''),
        cookieDomainRewrite: '', cookiePathRewrite: '/bookfinder-proxy/',
        timeout: 4500, proxyTimeout: 4000,
        configure(proxy) {
          proxy.on('proxyReq', (req) => {
            const cookies = String(req.getHeader('cookie') || '').split(';')
              .map((c) => c.trim()).filter((c) => /^(session-id|aws-waf-token|search_prefs)=/.test(c))
            req.removeHeader('authorization')
            req.removeHeader('origin')
            req.removeHeader('referer')
            req.setHeader('cookie', cookies.join('; '))
          })
          proxy.on('proxyRes', (res) => {
            res.headers['cache-control'] = 'no-store'
            res.headers['content-security-policy'] = "sandbox; default-src 'none'"
            res.headers['x-content-type-options'] = 'nosniff'
          })
        },
      },
    },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
})
