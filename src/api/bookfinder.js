import { CapacitorHttp } from '@capacitor/core'
import { cfg, getSettings } from '../config'
import { lang } from '../i18n'
import { isNative } from '../platform'
import { parseBookFinder } from './bookfinder-parser'
import { BOOKFINDER_ORIGIN, createBookFinderClient } from './bookfinder-client'

const createLookup = (proxy) => createBookFinderClient({
  parse: parseBookFinder,
  // The Docker helper may need a one-off browser renewal. Fast scanning still returns
  // another available provider after 400 ms while this request continues in the background.
  timeout: 28000,
  async request(path, locale, timeout) {
    const headers = { Accept: 'text/html', 'Accept-Language': locale }
    if (isNative()) {
      const relay = /^https?:\/\//i.test(proxy)
      const budget = relay ? timeout : 3500
      const r = await CapacitorHttp.get({
        url: `${relay ? proxy.replace(/\/$/, '') : BOOKFINDER_ORIGIN}${path}`, headers, responseType: 'text',
        connectTimeout: budget, readTimeout: budget,
      })
      return { status: r.status, headers: r.headers, text: typeof r.data === 'string' ? r.data : '' }
    }
    // Docker and the development server provide this fixed-host relay. A static host can supply its own.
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

let lookup, activeProxy
export function bookFinderByIsbn(isbn) {
  const proxy = cfg('bookfinderProxy')
  // Changing the relay immediately clears an old route's backoff/cache.
  if (!lookup || activeProxy !== proxy) {
    activeProxy = proxy
    lookup = createLookup(proxy)
  }
  const selected = getSettings().lang
  return lookup(isbn, selected === 'system' ? lang : selected || lang)
}
