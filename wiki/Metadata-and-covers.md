# Metadata and covers

## Sources

Google Books, Open Library and BookFinder provide metadata by ISBN. Choose the preferred source in
**Settings › Book information**; each field comes from the first available source that provides it.
Google Books remains the default.

BookFinder searches use the app language (French or English). Covers use the ISBN-13 address
`https://pictures.abebooks.com/isbn/<ISBN>.jpg`, without a size suffix. A missing or unavailable
BookFinder result leaves the other sources available. Text searches continue to use Google Books and Open Library.

Google Books is called with the API key (`VITE_GOOGLE_BOOKS_KEY`): keyless requests are always refused by Google
(error 429, anonymous quota at zero), so that method was dropped.

Checks applied to every record: spaces and empty values (“undefined”, “N/A”…) removed, plausible page count, date containing
a year, ISBN validated with its check digit and converted to ISBN-13, summary too short ignored, duplicate authors removed.

On a book: **Edit › Choose the information source** compares all three sources field by field; tap the value to
keep or “All from …”. The comparison scrolls horizontally on narrow screens. Only covers that really display are offered.

When scanning, the first usable response gives the other sources up to 400 ms to complete it. Available fields
follow the preferred order; a slow source does not hold up an available result. A full check (missing fields,
verified cover) then runs in the background.

## BookFinder requests and sessions

BookFinder is queried by ISBN only, in the app language (French or English). Text searches use Google Books
and Open Library. Successful metadata responses are cached in memory for up to 24 hours, with at most 200 entries;
concurrent requests for the same ISBN and language share one request. Restarting the app clears this cache.

Docker includes a local Python helper using a persistent `curl_cffi` session and a stable, ordinary Chrome
User-Agent. Its connection and anonymous cookie jar are reused across ISBN requests, with real cookie expiry
preserved. Application cookies and credentials are never forwarded to BookFinder, and upstream tokens are never
sent to the app. No cookie file or browser profile is persisted.

When BookFinder returns an AWS WAF challenge (HTTP 202), the helper launches Chromium headless shell to load
the actual BookFinder page and run its normal JavaScript. It transfers the resulting cookies into the same
`curl_cffi` session, closes the browser/driver, and retries the original request once. Chromium runs only during
renewal; simultaneous requests share the renewal. A later challenge triggers another renewal. A CAPTCHA or failed
renewal pauses requests for five minutes; no CAPTCHA puzzle interaction is automated.

The helper listens only on `127.0.0.1:8081` inside the container; Nginx exposes only the validated ISBN routes at
`/bookfinder-proxy/`. It extracts a compact JSON record from the HTML/Flight data and caches that JSON for five minutes, bounded to 64 entries and 8 MiB. The browser never downloads the BookFinder page HTML. The app's
24-hour metadata cache remains independent. A cold renewal has a 28-second client budget, while a scan with an
available alternative source still waits no more than 400 ms for additional fields.

Android is independent: its native BookFinder plugin uses direct HTTPS requests and the phone's cookie jar.
On an expired challenge, it creates an isolated system WebView with no app bridge, loads BookFinder's normal
JavaScript, then destroys that WebView as soon as the renewed token is available. The response is parsed locally
into the same compact JSON record. No Docker URL, Python runtime, bundled browser or additional JS engine is
required in the APK. Renewal is bounded to 15 seconds and stops when the app is paused. Idle lookups perform no
periodic WebView polling. Android retains only the app's normal WebView after renewal.

MicroQuickJS was evaluated but is not used: its restricted JS environment has no browser DOM, fetch, Promise or
WebAssembly globals, so it is not a drop-in environment for the browser challenge.
Purely static deployments need a same-origin relay because of browser CORS restrictions.

## Publication dates

Complete dates display as **DD/MM/YYYY** in French and **MM/DD/YYYY** in English, including record editing
and source comparison. Year-only and year/month metadata retain that precision. Dates are normalized to ISO for
storage, backups and exports; changing the interface language does not reinterpret or rewrite stored dates.

## Covers

There is always a cover: a verified image, otherwise a generated cover (gradient + title + author).

Order tried: saved cover, other images from the sources, AbeBooks by ISBN (`pictures.abebooks.com`), Open Library by ISBN. An image is rejected if it returns 404 or is
tiny (“no cover” image). A temporary network error is retried (3 times). Images only load when they come near the screen.

Taking a cover photo: the 4 corners of the book are detected automatically, can be adjusted with a magnifier, then the
perspective is corrected (like document-scanning apps).

## Cache

Each cover is reduced to 300 px wide and recompressed as **AVIF** if the browser can encode it, otherwise **WebP**,
otherwise JPEG (a few KB per image). The cache has a maximum size (Settings › Covers, 40 MB by default): beyond it,
the least recently seen images are deleted. Missing images are remembered for 7 days to avoid asking again.

Google Books images cannot be read directly by a browser (CORS): the Android app downloads them natively, the Docker
server relays them (`/img-proxy/`, fixed Google hosts only). On a static site without a relay, they are checked and shown
directly, without recompression.
