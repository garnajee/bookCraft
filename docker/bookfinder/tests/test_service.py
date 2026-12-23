from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar
from pathlib import Path
import sys
import json
from html import escape
from urllib.parse import urlsplit
import threading
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from service import BookFinder, Result, USER_AGENT, replace_cookies, search_path

ISBN = '9782207188897'
OTHER = '9782070360024'
PATH = f'/isbn/{ISBN}/?isbn={ISBN}&language=FR'
COOKIE = dict(name='aws-waf-token', value='test-token', domain='.bookfinder.com', path='/',
              expires=2000000000, secure=True, httpOnly=True)


class Cookies:
    def __init__(self):
        self.jar = CookieJar()

    def clear(self):
        self.jar.clear()


class Response:
    def __init__(self, status=200, text='metadata', action=''):
        self.status_code = status
        self.text = text
        self.content = text.encode()
        self.headers = {'x-amzn-waf-action': action} if action else {}


class Session:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.cookies = Cookies()
        self.calls = []

    def get(self, url, **kwargs):
        self.calls.append((url, kwargs))
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        if response.status_code == 200:
            isbn = urlsplit(url).path.split('/')[2]
            response.text = f'<div itemscope itemtype="http://schema.org/Book"><meta itemprop="isbn" content="{isbn}"><meta itemprop="name" content="{escape(response.text, quote=True)}"></div>'
            response.content = response.text.encode()
        return response


class ServiceTests(unittest.TestCase):
    def test_validated_query_has_fixed_host_isbn_and_app_language(self):
        from urllib.parse import parse_qs, urlsplit
        for language, locale, currency, destination in [('FR', 'fr-FR', 'EUR', 'FR'), ('EN', 'en-US', 'USD', 'US')]:
            path, selected_locale = search_path(PATH.replace('language=FR', 'language=' + language) + '&destination=evil&url=https://evil.example')
            query = parse_qs(urlsplit(path).query)
            self.assertEqual(selected_locale, locale)
            self.assertEqual(query['isbn'], [ISBN])
            self.assertEqual(query['currency'], [currency])
            self.assertEqual(query['destination'], [destination])
            self.assertNotIn('url', query)
            self.assertEqual(query['mode'], ['ADVANCED'])

    def test_rejects_bad_isbn_paths_and_ambiguous_queries(self):
        for path in ['/isbn/9782207188898/', '/isbn/123/', '/other/', '//evil.example/isbn/' + ISBN + '/',
                     f'https://evil.example/isbn/{ISBN}/', PATH + '&isbn=' + OTHER, PATH + '&language=EN',
                     PATH.replace('language=FR', 'language=OTHER')]:
            with self.subTest(path=path), self.assertRaises(ValueError):
                search_path(path)

    def test_classic_chrome_user_agent(self):
        self.assertIn('Chrome/', USER_AGENT)
        self.assertNotIn('Headless', USER_AGENT)
        self.assertNotIn('curl', USER_AGENT)

    def test_success_reuses_http_session_and_caches_without_browser(self):
        session = Session(Response(), Response(text='other'))
        with patch('service.browser_cookies', side_effect=AssertionError('No browser expected')):
            client = BookFinder(session, renew=lambda *_: self.fail('No browser expected'))
            self.assertEqual(json.loads(client.get(PATH).body)['title'], 'metadata')
            self.assertEqual(client.get(PATH).session, 'cached')
            self.assertEqual(json.loads(client.get(f'/isbn/{OTHER}/').body)['title'], 'other')
        self.assertEqual(len(session.calls), 2)
        self.assertEqual(session.calls[0][1]['headers']['Accept-Language'], 'fr-FR')
        self.assertFalse(session.calls[0][1]['allow_redirects'])

    def test_challenge_renews_browser_once_then_retries_same_curl_session(self):
        session = Session(Response(202), Response(text='after renewal'), Response(text='other'))
        renewals = []
        def renew(path, locale):
            renewals.append((path, locale))
            return [COOKIE]
        client = BookFinder(session, renew=renew)
        result = client.get(PATH)
        self.assertEqual(result.status, 200)
        self.assertEqual(result.session, 'renewed')
        self.assertEqual(len(renewals), 1)
        self.assertEqual(renewals[0][1], 'fr-FR')
        self.assertEqual(session.calls[0][0], session.calls[1][0])
        self.assertEqual([cookie.name for cookie in session.cookies.jar], ['aws-waf-token'])
        self.assertEqual(client.get(f'/isbn/{OTHER}/').session, 'reused')
        self.assertEqual(len(renewals), 1)

    def test_expired_session_is_renewed_again_when_next_challenge_appears(self):
        clock = [1]
        session = Session(Response(202), Response(), Response(202), Response())
        renewals = []
        client = BookFinder(session, renew=lambda *_: renewals.append(True) or [COOKIE], clock=lambda: clock[0])
        self.assertEqual(client.get(PATH).session, 'renewed')
        clock[0] += 301
        self.assertEqual(client.get(PATH).session, 'renewed')
        self.assertEqual(len(renewals), 2)

    def test_concurrent_requests_share_one_challenge_renewal_and_one_lookup(self):
        session = Session(Response(202), Response())
        started = threading.Event()
        release = threading.Event()
        renewals = []
        def renew(*_):
            renewals.append(True)
            started.set()
            self.assertTrue(release.wait(2))
            return [COOKIE]
        client = BookFinder(session, renew=renew)
        with ThreadPoolExecutor(max_workers=8) as pool:
            jobs = [pool.submit(client.get, PATH) for _ in range(8)]
            self.assertTrue(started.wait(2))
            release.set()
            results = [job.result(timeout=3) for job in jobs]
        self.assertTrue(all(result.status == 200 for result in results))
        self.assertEqual(len(renewals), 1)
        self.assertEqual(len(session.calls), 2)

    def test_browser_failure_is_backed_off_then_retried_after_five_minutes(self):
        clock = [10]
        session = Session(Response(202), Response(202), Response())
        renewals = []
        def renew(*_):
            renewals.append(True)
            if len(renewals) == 1:
                raise TimeoutError('No token')
            return [COOKIE]
        client = BookFinder(session, renew=renew, clock=lambda: clock[0])
        self.assertEqual(client.get(PATH).action, 'challenge')
        self.assertEqual(client.get(f'/isbn/{OTHER}/').status, 202)
        self.assertEqual(len(session.calls), 1)
        clock[0] += 300
        self.assertEqual(client.get(PATH).status, 200)
        self.assertEqual(len(renewals), 2)

    def test_rejected_new_token_never_causes_retry_loop(self):
        session = Session(Response(202), Response(202))
        renewals = []
        client = BookFinder(session, renew=lambda *_: renewals.append(True) or [COOKIE])
        self.assertEqual(client.get(PATH).action, 'challenge')
        self.assertEqual(client.get(PATH).status, 202)
        self.assertEqual(len(renewals), 1)
        self.assertEqual(len(session.calls), 2)

    def test_explicit_captcha_and_rate_limit_do_not_launch_browser(self):
        for response in [Response(405, action='captcha'), Response(429)]:
            session = Session(response)
            client = BookFinder(session, renew=lambda *_: self.fail('No browser for CAPTCHA/rate limit'))
            self.assertEqual(client.get(PATH).status, 202)
            self.assertEqual(len(session.calls), 1)

    def test_normal_401_and_403_renew_once(self):
        for status in (401, 403):
            session = Session(Response(status), Response())
            renewals = []
            client = BookFinder(session, renew=lambda *_: renewals.append(True) or [COOKIE])
            self.assertEqual(client.get(PATH).status, 200)
            self.assertEqual(len(renewals), 1)

    def test_language_separates_cache_and_upstream_headers(self):
        session = Session(Response(text='fr'), Response(text='en'))
        client = BookFinder(session)
        self.assertEqual(json.loads(client.get(PATH).body)['title'], 'fr')
        self.assertEqual(json.loads(client.get(PATH.replace('language=FR', 'language=EN')).body)['title'], 'en')
        self.assertEqual(json.loads(client.get(PATH).body)['title'], 'fr')
        self.assertEqual(len(session.calls), 2)
        self.assertEqual(session.calls[1][1]['headers']['Accept-Language'], 'en-US')

    def test_missing_isbn_does_not_block_other_books(self):
        session = Session(Response(404), Response())
        client = BookFinder(session)
        self.assertEqual(client.get(PATH).status, 404)
        self.assertEqual(client.get(f'/isbn/{OTHER}/').status, 200)

    def test_metadata_cache_remains_available_during_waf_backoff(self):
        session = Session(Response(), Response(429))
        client = BookFinder(session)
        self.assertEqual(client.get(PATH).status, 200)
        self.assertEqual(client.get(f'/isbn/{OTHER}/').status, 202)
        self.assertEqual(json.loads(client.get(PATH).body)['title'], 'metadata')
        self.assertEqual(len(session.calls), 2)

    def test_cookie_transfer_preserves_expiry_and_discards_expired_or_foreign_domains(self):
        session = Session()
        replace_cookies(session, [COOKIE, {**COOKIE, 'name': 'old', 'expires': 1},
                                 {**COOKIE, 'name': 'foreign', 'domain': 'evil.example'}], now=lambda: 100)
        cookies = list(session.cookies.jar)
        self.assertEqual(len(cookies), 1)
        self.assertEqual(cookies[0].expires, 2000000000)
        self.assertTrue(cookies[0].secure)
        self.assertTrue(cookies[0].has_nonstandard_attr('HttpOnly'))
        self.assertEqual(cookies[0].domain, '.bookfinder.com')

    def test_network_failure_pauses_and_never_logs_cookie_values(self):
        session = Session(TimeoutError('secret-token-not-for-logs'))
        client = BookFinder(session)
        with self.assertLogs('bookfinder', level='WARNING') as logs:
            self.assertEqual(client.get(PATH).status, 202)
        self.assertNotIn('secret-token-not-for-logs', str(logs.output))
        self.assertEqual(client.get(PATH).status, 202)
        self.assertEqual(len(session.calls), 1)

    def test_cache_memory_is_bounded(self):
        clock = [0]
        session = Session(Response(text='x' * 10), Response(text='y' * 10))
        client = BookFinder(session, clock=lambda: clock[0])
        with patch('service.MAX_CACHE_BYTES', 400):
            client.get(PATH)
            client.get(f'/isbn/{OTHER}/')
        self.assertLessEqual(client.cache_bytes, 400)
        self.assertEqual(len(client.cache), 1)


if __name__ == '__main__':
    unittest.main()
