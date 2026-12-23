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

The Android app uses `CapacitorHttp`; Docker provides a relay restricted to BookFinder's host. BookFinder is
unavailable on a purely static deployment without a relay because of browser CORS restrictions; Google Books,
Open Library and the existing cover fallbacks remain available.

Cookies issued by BookFinder are retained by the platform and reused while valid. An ordinary HTTP 401/403
response outside a challenge triggers at most one session refresh and retry. A WAF challenge (including HTTP 202)
suspends BookFinder requests for five minutes and leaves the other sources available. HTTP requests alone cannot
guarantee creation or renewal of an AWS WAF challenge token. No cookie or token from a user's captured request is
embedded in the app.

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
