import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { bookFinderPath, createBookFinderClient } from '../src/api/bookfinder-client.js'

const ISBN = '9782207188897'
const ok = (text = 'book') => ({ status: 200, headers: {}, text })
const record = (text, isbn) => ({ title: text, isbn, source: 'bookfinder' })
const deferred = () => {
  let resolve
  const promise = new Promise((r) => { resolve = r })
  return { promise, resolve }
}
const tick = () => new Promise((r) => setImmediate(r))

test('ISBN request mirrors advanced search and follows the application language', () => {
  for (const [locale, language, currency, destination] of [
    ['fr-FR', 'FR', 'EUR', 'FR'], ['FR', 'FR', 'EUR', 'FR'],
    ['en-US', 'EN', 'USD', 'US'], ['en', 'EN', 'USD', 'US'],
  ]) {
    const url = new URL(bookFinderPath(ISBN, locale), 'https://www.bookfinder.com')
    assert.equal(url.pathname, `/isbn/${ISBN}/`)
    assert.equal(url.searchParams.get('isbn'), ISBN)
    assert.equal(url.searchParams.get('language'), language)
    assert.equal(url.searchParams.get('currency'), currency)
    assert.equal(url.searchParams.get('destination'), destination)
    assert.equal(url.searchParams.get('binding'), 'ANY')
    assert.equal(url.searchParams.get('condition'), 'ANY')
    assert.equal(url.searchParams.get('mode'), 'ADVANCED')
    assert.equal(url.searchParams.has('_rsc'), false)
  }
})

test('successful metadata stays cached for 24 hours, then refreshes', async () => {
  let time = 1_000
  let calls = 0
  const lookup = createBookFinderClient({
    now: () => time, parse: record,
    request: async () => { calls++; return ok(`edition ${calls}`) },
  })
  const first = await lookup(ISBN, 'fr')
  time += 24 * 3600e3 - 1
  assert.equal(await lookup(ISBN, 'fr'), first)
  assert.equal(calls, 1)
  time++
  assert.equal((await lookup(ISBN, 'fr')).title, 'edition 2')
  assert.equal(calls, 2)
})

test('cache is bounded to 200 records', async () => {
  let calls = 0
  const lookup = createBookFinderClient({
    parse: record, request: async () => { calls++; return ok() },
  })
  for (let i = 0; i < 201; i++) await lookup(`isbn-${i}`, 'en')
  assert.equal(calls, 201)
  await lookup('isbn-200', 'en')
  assert.equal(calls, 201)
  await lookup('isbn-0', 'en')
  assert.equal(calls, 202)
})

test('simultaneous ISBN/language lookups share a single request and parse', async () => {
  const response = deferred()
  let calls = 0
  let parses = 0
  const lookup = createBookFinderClient({
    parse: (...args) => { parses++; return record(...args) },
    request: async () => { calls++; return response.promise },
  })
  const jobs = Array.from({ length: 10 }, () => lookup(ISBN, 'fr'))
  assert.equal(calls, 1)
  response.resolve(ok())
  const records = await Promise.all(jobs)
  assert.equal(parses, 1)
  assert.ok(records.every((r) => r === records[0]))
})

test('cache and pending requests separate ISBNs and application languages', async () => {
  const calls = []
  const lookup = createBookFinderClient({
    parse: record,
    request: async (path, locale) => { calls.push([path, locale]); return ok(locale) },
  })
  const [fr, en] = await Promise.all([lookup(ISBN, 'fr'), lookup(ISBN, 'en')])
  assert.equal(fr.title, 'fr')
  assert.equal(en.title, 'en')
  await lookup('9780000000000', 'fr')
  await lookup(ISBN, 'fr')
  await lookup(ISBN, 'en')
  assert.equal(calls.length, 3)
})

for (const status of [401, 403]) {
  test(`HTTP ${status} renews an ordinary session once across concurrent ISBNs`, async () => {
    const bootstrap = deferred()
    const requests = []
    const attempts = new Map()
    const lookup = createBookFinderClient({
      parse: record,
      request: async (path, locale) => {
        requests.push({ path, locale })
        if (path === '/') return bootstrap.promise
        const attempt = (attempts.get(path) || 0) + 1
        attempts.set(path, attempt)
        return attempt === 1 ? { status, text: '', headers: {} } : ok()
      },
    })
    const jobs = [lookup(ISBN, 'fr'), lookup('9780000000000', 'fr')]
    await tick()
    assert.equal(requests.filter((r) => r.path === '/').length, 1)
    bootstrap.resolve(ok('welcome'))
    const result = await Promise.all(jobs)
    assert.ok(result.every(Boolean))
    assert.equal(requests.length, 5)
    assert.ok(requests.every((r) => r.locale === 'fr'))
    assert.deepEqual([...attempts.values()], [2, 2])
  })
}

test('renewal failure is shared, returns null, and stops further network traffic during backoff', async () => {
  const bootstrap = deferred()
  const paths = []
  const lookup = createBookFinderClient({
    parse: record,
    request: async (path) => {
      paths.push(path)
      return path === '/' ? bootstrap.promise : { status: 401, headers: {}, text: '' }
    },
  })
  const jobs = [lookup(ISBN), lookup('9780000000000')]
  await tick()
  bootstrap.resolve({ status: 403, headers: {}, text: '' })
  assert.deepEqual(await Promise.all(jobs), [null, null])
  assert.equal(paths.filter((p) => p === '/').length, 1)
  assert.equal(await lookup('9780000000001'), null)
  assert.equal(paths.length, 3)
})

test('a late expired response reuses the already renewed session', async () => {
  const late = deferred()
  let renewals = 0
  const attempts = new Map()
  const lookup = createBookFinderClient({
    parse: record,
    request: async (path) => {
      if (path === '/') { renewals++; return ok('welcome') }
      const attempt = (attempts.get(path) || 0) + 1
      attempts.set(path, attempt)
      if (attempt > 1) return ok()
      return path.includes(ISBN) ? { status: 401, headers: {}, text: '' } : late.promise
    },
  })
  const first = lookup(ISBN)
  const second = lookup('9780000000000')
  assert.ok(await first)
  late.resolve({ status: 403, headers: {}, text: '' })
  assert.ok(await second)
  assert.equal(renewals, 1)
  assert.deepEqual([...attempts.values()], [2, 2])
})

test('a late expired response does not renew again after a shared renewal failure', async () => {
  const late = deferred()
  let renewals = 0
  const lookup = createBookFinderClient({
    parse: record,
    request: async (path) => {
      if (path === '/') { renewals++; return { status: 202, text: '', headers: {} } }
      return path.includes(ISBN) ? { status: 401, headers: {}, text: '' } : late.promise
    },
  })
  const first = lookup(ISBN)
  const second = lookup('9780000000000')
  assert.equal(await first, null)
  late.resolve({ status: 403, headers: {}, text: '' })
  assert.equal(await second, null)
  assert.equal(renewals, 1)
})

for (const status of [204, 404]) {
  test(`HTTP ${status} caches an absent ISBN for five minutes without pausing other books`, async () => {
    let time = 1_000
    let calls = 0
    let parses = 0
    const lookup = createBookFinderClient({
      now: () => time,
      parse: (...args) => { parses++; return record(...args) },
      request: async () => {
        calls++
        return calls === 1 ? { status, headers: {}, text: '' } : ok()
      },
    })
    assert.equal(await lookup(ISBN), null)
    assert.equal(parses, 0)
    assert.ok(await lookup('9780000000000'))
    assert.equal(await lookup(ISBN), null)
    assert.equal(calls, 2)
    time += 5 * 60e3
    assert.ok(await lookup(ISBN))
    assert.equal(calls, 3)
  })
}

for (const response of [
  { status: 202, text: '', headers: {} },
  { status: 403, text: '', headers: { 'X-Amzn-Waf-Action': 'challenge' } },
  { status: 403, text: '', headers: { 'x-amzn-waf-action': 'captcha' } },
  { status: 200, text: '<div id="captcha-container">challenge</div>', headers: {} },
  { status: 200, text: '<script>window.gokuProps = {key:"challenge"}</script>', headers: {} },
  { status: 429, text: '', headers: {} },
]) {
  test(`challenge/rate limit ${JSON.stringify(response)} has no retry and pauses for five minutes`, async () => {
    let time = 1_000
    let calls = 0
    let parses = 0
    const lookup = createBookFinderClient({
      now: () => time,
      parse: (...args) => { parses++; return record(...args) },
      request: async () => { calls++; return calls === 1 ? response : ok() },
    })
    assert.equal(await lookup(ISBN), null)
    assert.equal(calls, 1)
    assert.equal(parses, 0)
    time += 5 * 60e3 - 1
    assert.equal(await lookup('9780000000000'), null)
    assert.equal(calls, 1)
    time++
    assert.ok(await lookup(ISBN))
    assert.equal(calls, 2)
  })
}

test('ordinary HTML that loads an AWS WAF integration script is still parsed', async () => {
  let parses = 0
  const html = '<script src="https://example.aws-waf.example/awswaf.js"></script><h1>A book</h1>'
  const lookup = createBookFinderClient({
    request: async () => ok(html),
    parse: (text, isbn) => { parses++; return { title: 'A book', isbn } },
  })
  assert.equal((await lookup(ISBN)).title, 'A book')
  assert.equal(parses, 1)
})

test('an already cached book remains available while new requests are paused', async () => {
  let calls = 0
  const lookup = createBookFinderClient({
    parse: record,
    request: async () => { calls++; return calls === 1 ? ok() : { status: 429, headers: {}, text: '' } },
  })
  const first = await lookup(ISBN)
  assert.equal(await lookup('9780000000000'), null)
  assert.equal(await lookup(ISBN), first)
  assert.equal(calls, 2)
})

test('pausing Android cancels a lookup without blocking the next foreground lookup', async () => {
  let calls = 0
  const lookup = createBookFinderClient({ parse: record, request: async () => ++calls === 1 ? { status: 499, cancelled: true, text: '' } : ok() })
  assert.equal(await lookup(ISBN), null)
  assert.ok(await lookup(ISBN))
  assert.equal(calls, 2)
})

test('transport timeout and network errors return null and preserve the fast failure policy', async () => {
  for (const error of [Object.assign(new Error('aborted'), { name: 'AbortError' }), new Error('offline')]) {
    let calls = 0
    const budgets = []
    const lookup = createBookFinderClient({
      timeout: 125, parse: record,
      request: async (path, locale, timeout) => {
        calls++
        budgets.push(timeout)
        throw error
      },
    })
    assert.equal(await lookup(ISBN), null)
    assert.equal(await lookup(ISBN), null)
    assert.equal(calls, 1)
    assert.deepEqual(budgets, [125])
  }
})

test('parsing errors fail closed and do not leave a rejected pending promise', async () => {
  let time = 1_000
  let parses = 0
  const lookup = createBookFinderClient({
    now: () => time, request: async () => ok(),
    parse: (...args) => { if (++parses === 1) throw new Error('malformed'); return record(...args) },
  })
  assert.equal(await lookup(ISBN), null)
  time += 5 * 60e3
  assert.ok(await lookup(ISBN))
  assert.equal(parses, 2)
})

test('implementation does not embed session cookies or WAF tokens', async () => {
  for (const file of ['bookfinder-client.js', 'bookfinder.js']) {
    const source = await readFile(new URL(`../src/api/${file}`, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /(?:session-id|aws-waf-token)\s*=/i)
    assert.doesNotMatch(source, /['"]?Cookie['"]?\s*:/i)
  }
})
