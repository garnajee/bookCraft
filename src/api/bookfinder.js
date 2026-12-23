import { CapacitorHttp } from '@capacitor/core'
import { cfg, getSettings } from '../config'
import { lang } from '../i18n'
import { isNative } from '../platform'
import { parseBookFinder } from './bookfinder-parser'
import { BOOKFINDER_ORIGIN, createBookFinderClient } from './bookfinder-client'

const lookup = createBookFinderClient({
  parse: parseBookFinder,
  async request(path, locale, timeout) {
    const headers = { Accept: 'text/html', 'Accept-Language': locale }
    if (isNative()) {
      const r = await CapacitorHttp.get({
        url: `${BOOKFINDER_ORIGIN}${path}`, headers, responseType: 'text',
        connectTimeout: timeout, readTimeout: timeout,
      })
      return { status: r.status, headers: r.headers, text: typeof r.data === 'string' ? r.data : '' }
    }
    // Docker and the development server provide this fixed-host relay. A static host can supply its own.
    const proxy = cfg('bookfinderProxy')
    if (!proxy) throw new Error('BookFinder relay unavailable')
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeout)
    try {
      const r = await fetch(`${proxy.replace(/\/$/, '')}${path}`, {
        headers, credentials: 'same-origin', cache: 'no-store', signal: ctl.signal,
      })
      return { status: r.status, headers: Object.fromEntries(r.headers), text: await r.text() }
    } finally { clearTimeout(timer) }
  },
})

export const bookFinderByIsbn = (isbn) => lookup(isbn, getSettings().lang === 'system' ? lang : getSettings().lang || lang)
