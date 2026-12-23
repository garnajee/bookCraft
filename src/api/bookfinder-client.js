// HTTP/session policy independent of the platform, so failure and concurrency paths can be tested.
export const BOOKFINDER_ORIGIN = 'https://www.bookfinder.com'

export function bookFinderPath(isbn, locale = 'en-US') {
  const fr = locale.toLowerCase().startsWith('fr')
  const params = new URLSearchParams({
    author: '', binding: 'ANY', condition: 'ANY', currency: fr ? 'EUR' : 'USD',
    destination: fr ? 'FR' : 'US', firstEdition: 'false', isbn, keywords: '',
    language: fr ? 'FR' : 'EN', maxPrice: '', minPrice: '', noIsbn: 'false',
    noPrintOnDemand: 'false', publicationMaxYear: '', publicationMinYear: '',
    publisher: '', bunchKey: '', signed: 'false', title: '', viewAll: 'false', mode: 'ADVANCED',
  })
  return `/isbn/${isbn}/?${params}`
}

export function createBookFinderClient({ request, parse, now = Date.now, timeout = 3500 }) {
  const cache = new Map()
  const pending = new Map()
  let blockedUntil = 0
  let renewal
  let sessionGeneration = 0
  const pause = () => { blockedUntil = now() + 5 * 60e3 }
  const challenged = (r) => r.status === 202 || Object.entries(r.headers || {}).some(([k, v]) =>
    k.toLowerCase() === 'x-amzn-waf-action' && /challenge|captcha/i.test(v)) ||
    /(?:id=["']captcha-container["']|window\.gokuProps\s*=)/i.test(r.text || '')

  // The platform cookie jar applies Set-Cookie/Expires/Max-Age, including rotated tokens.
  // Bootstrap only after a rejected session, shared by simultaneous lookups.
  const renew = (locale) => {
    if (!renewal) renewal = request('/', locale, timeout).then((r) => {
      if (challenged(r) || r.status < 200 || r.status >= 300) throw new Error('BookFinder session unavailable')
      sessionGeneration++
    }).finally(() => { renewal = null })
    return renewal
  }

  return async function lookup(isbn, locale = 'en-US') {
    const key = `${locale}:${isbn}`
    const hit = cache.get(key)
    if (hit && hit.expires > now()) return hit.record
    if (pending.has(key)) return pending.get(key)
    if (now() < blockedUntil) return null
    const job = (async () => {
      try {
        const generation = sessionGeneration
        const path = bookFinderPath(isbn, locale)
        let r = await request(path, locale, timeout)
        if (r.cancelled) return null // Android foreground work cancelled on pause; retry on return.
        // A WAF challenge is not session expiry: do not hammer it with retries.
        if (challenged(r) || r.status === 429) { pause(); return null }
        if (r.status === 401 || r.status === 403) {
          if (now() < blockedUntil) return null
          if (generation === sessionGeneration) await renew(locale)
          if (now() < blockedUntil) return null
          r = await request(path, locale, timeout)
        }
        if (challenged(r) || (r.status !== 404 && (r.status < 200 || r.status >= 300))) { pause(); return null }
        const record = r.status === 204 || r.status === 404 ? null : parse(r.text, isbn)
        cache.delete(key)
        cache.set(key, { record, expires: now() + (record ? 24 * 3600e3 : 5 * 60e3) })
        while (cache.size > 200) cache.delete(cache.keys().next().value)
        return record
      } catch {
        pause()
        return null
      }
    })().finally(() => pending.delete(key))
    pending.set(key, job)
    return job
  }
}
