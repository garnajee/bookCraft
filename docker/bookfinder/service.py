"""Anonymous BookFinder transport. Cookies and browser processes stay on the server."""
from collections import OrderedDict
from dataclasses import dataclass
from http.cookiejar import Cookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import logging
import json
import re
import threading
import time
from urllib.parse import parse_qs, urlencode, urlsplit
from metadata import parse_metadata

ORIGIN = 'https://www.bookfinder.com'
# Stable, ordinary Chrome UA matching the pinned curl_cffi Chrome profile.
USER_AGENT = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
              'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36')
HTTP_TIMEOUT = 5
BROWSER_TIMEOUT = 15
BACKOFF = 300
MAX_BODY = 2 * 1024 * 1024
MAX_CACHE_BYTES = 8 * 1024 * 1024
LOG = logging.getLogger('bookfinder')


@dataclass(frozen=True)
class Result:
    status: int
    body: bytes = b''
    action: str = ''
    session: str = 'reused'


def search_path(path):
    """Rebuild the query from validated ISBN/language; never accept an upstream URL."""
    url = urlsplit(path)
    match = re.fullmatch(r'/isbn/(\d{13})/', url.path)
    if not match or url.scheme or url.netloc:
        raise ValueError('Invalid ISBN path')
    isbn = match[1]
    if sum(int(digit) * (1 if i % 2 == 0 else 3) for i, digit in enumerate(isbn)) % 10:
        raise ValueError('Invalid ISBN checksum')
    query = parse_qs(url.query, keep_blank_values=True, max_num_fields=40)
    if query.get('isbn', [isbn]) != [isbn]:
        raise ValueError('ISBN mismatch')
    lang = query.get('language', ['EN'])
    if len(lang) != 1 or lang[0] not in ('FR', 'EN'):
        raise ValueError('Invalid language')
    fr = lang[0] == 'FR'
    params = dict(author='', binding='ANY', condition='ANY', currency='EUR' if fr else 'USD',
                  destination='FR' if fr else 'US', firstEdition='false', isbn=isbn, keywords='',
                  language=lang[0], maxPrice='', minPrice='', noIsbn='false', noPrintOnDemand='false',
                  publicationMaxYear='', publicationMinYear='', publisher='', bunchKey='',
                  signed='false', title='', viewAll='false', mode='ADVANCED')
    return f'{url.path}?{urlencode(params)}', 'fr-FR' if fr else 'en-US'


def waf_action(response):
    action = response.headers.get('x-amzn-waf-action', '').lower()
    if action in ('challenge', 'captcha'):
        return action
    if response.status_code == 202:
        return 'challenge'
    if re.search(r'(?:id=[\'"]captcha-container[\'"]|window\.gokuProps\s*=)', response.text, re.I):
        return 'challenge'
    return ''


def browser_cookies(path, locale):
    """Run the site's normal JavaScript once, then release Chromium and its driver."""
    from playwright.sync_api import sync_playwright
    deadline = time.monotonic() + BROWSER_TIMEOUT
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, timeout=BROWSER_TIMEOUT * 1000)
        try:
            context = browser.new_context(user_agent=USER_AGENT, locale=locale)
            page = context.new_page()
            page.goto(ORIGIN + path, wait_until='domcontentloaded',
                      timeout=max(1, int((deadline - time.monotonic()) * 1000)))
            while time.monotonic() < deadline:
                # Do not automate CAPTCHA interactions; only the site's own normal scripts run.
                cookies = context.cookies(ORIGIN)
                if any(c['name'] == 'aws-waf-token' for c in cookies):
                    return cookies
                page.wait_for_timeout(200)
            raise TimeoutError('BookFinder did not issue a session token')
        finally:
            browser.close()


def replace_cookies(session, cookies, now=time.time):
    # Keep real expiry, host-only/domain scope, Secure and HttpOnly; never invent a token TTL.
    session.cookies.clear()
    for data in cookies:
        domain = data.get('domain', '')
        if domain.lstrip('.') not in ('bookfinder.com', 'www.bookfinder.com'):
            continue
        expires = data.get('expires', -1)
        expires = int(expires) if expires and expires > 0 else None
        if expires is not None and expires <= now():
            continue
        session.cookies.jar.set_cookie(Cookie(
            version=0, name=data['name'], value=data['value'], port=None, port_specified=False,
            domain=domain, domain_specified=domain.startswith('.'), domain_initial_dot=domain.startswith('.'),
            path=data.get('path', '/'), path_specified=True, secure=data.get('secure', False),
            expires=expires, discard=expires is None, comment=None, comment_url=None,
            rest={'HttpOnly': True} if data.get('httpOnly') else {}, rfc2109=False,
        ))


class BookFinder:
    def __init__(self, session, renew=browser_cookies, clock=time.monotonic):
        self.session = session
        self.renew = renew
        self.clock = clock
        self.lock = threading.Lock()
        self.blocked_until = 0
        self.cache = OrderedDict()
        self.cache_bytes = 0

    def _cached(self, path):
        entry = self.cache.get(path)
        if entry and entry[0] > self.clock():
            self.cache.move_to_end(path)
            return Result(entry[1].status, entry[1].body, session='cached')
        if entry:
            self.cache_bytes -= len(self.cache.pop(path)[1].body)
        return None

    def get(self, raw_path):
        path, locale = search_path(raw_path)
        # One shared curl handle/connection pool and cookie jar, used serially. Concurrent expired
        # lookups therefore share the renewal, and identical lookups reuse the resulting response.
        with self.lock:
            cached = self._cached(path)
            if cached:
                return cached
            if self.clock() < self.blocked_until:
                return Result(202, action='challenge', session='unavailable')
            try:
                headers = {'Accept': 'text/html', 'Accept-Language': locale}
                response = self.session.get(ORIGIN + path, headers=headers,
                                            timeout=HTTP_TIMEOUT, allow_redirects=False)
                renewed = False
                action = waf_action(response)
                if action == 'captcha':
                    self.blocked_until = self.clock() + BACKOFF
                    return Result(202, action='captcha', session='unavailable')
                if action or response.status_code in (401, 403):
                    LOG.info('Refreshing anonymous session')
                    replace_cookies(self.session, self.renew(path, locale))
                    renewed = True
                    response = self.session.get(ORIGIN + path, headers=headers,
                                                timeout=HTTP_TIMEOUT, allow_redirects=False)
                    action = waf_action(response)
                if action or response.status_code in (401, 403, 429):
                    self.blocked_until = self.clock() + BACKOFF
                    return Result(202, action=action or 'challenge', session='unavailable')
                if response.status_code not in (200, 204, 404) or len(response.content) > MAX_BODY:
                    raise ValueError('Unexpected BookFinder response')
                record = parse_metadata(response.text, path.split('/')[2]) if response.status_code == 200 else None
                status = response.status_code if record or response.status_code != 200 else 404
                body = json.dumps(record, ensure_ascii=False, separators=(',', ':')).encode('utf-8') if status != 204 else b''
                result = Result(status, body, session='renewed' if renewed else 'reused')
                self.cache[path] = (self.clock() + (300 if body else 60), result)
                self.cache_bytes += len(body)
                while len(self.cache) > 64 or self.cache_bytes > MAX_CACHE_BYTES:
                    _, (_, removed) = self.cache.popitem(last=False)
                    self.cache_bytes -= len(removed.body)
                if renewed:
                    LOG.info('Anonymous session refreshed; browser closed')
                return result
            except Exception as error:
                # Cookie values and upstream HTML must never appear in logs.
                LOG.warning('BookFinder unavailable (%s)', type(error).__name__)
                self.blocked_until = self.clock() + BACKOFF
                return Result(202, action='challenge', session='unavailable')


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path in ('/', '/health'):
            result = Result(200, b'{"ready":true}')
        else:
            try:
                result = self.server.bookfinder.get(self.path)
            except ValueError:
                result = Result(400, b'{"error":"invalid_request"}')
        self.send_response(result.status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(result.body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-BookFinder-Session', result.session)
        if result.action:
            self.send_header('x-amzn-waf-action', result.action)
        self.end_headers()
        try:
            self.wfile.write(result.body)
        except (BrokenPipeError, ConnectionResetError):
            pass  # The background renewal/cache may still benefit the next lookup.

    def log_message(self, *_):
        pass


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 8

    def __init__(self, address, bookfinder):
        super().__init__(address, Handler)
        self.bookfinder = bookfinder
        self.slots = threading.BoundedSemaphore(4)

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            try:
                request.sendall(b'HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
            finally:
                self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()


if __name__ == '__main__':
    from curl_cffi import Session
    logging.basicConfig(level=logging.INFO, format='%(asctime)s bookfinder: %(message)s')
    with Session(impersonate='chrome', use_thread_local_curl=False,
                 headers={'User-Agent': USER_AGENT}) as session:
        Server(('127.0.0.1', 8081), BookFinder(session)).serve_forever()
