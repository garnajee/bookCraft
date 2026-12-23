# Metadata and covers

## Sources

Google Books first, Open Library as a complement (Settings › Book information to swap them).
For an ISBN, both sources are queried in parallel; each field comes from the first source that provides it.

Google Books is called with the API key (`VITE_GOOGLE_BOOKS_KEY`): keyless requests are always refused by Google
(error 429, anonymous quota at zero), so that method was dropped.

Checks applied to every record: spaces and empty values (“undefined”, “N/A”…) removed, plausible page count, date containing
a year, ISBN validated with its check digit and converted to ISBN-13, summary too short ignored, duplicate authors removed.

On a book: **Edit › Choose the information source** compares Google Books and Open Library field by field; tap the value to
keep or “All from …”. Only covers that really display are offered.

When scanning, the record shows as soon as the preferred source answers; a full check (missing fields, verified cover)
then runs in the background.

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
