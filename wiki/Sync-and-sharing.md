# Sync, sharing and profiles

## Where the data lives

On the device (browser or app IndexedDB) and, when sync is on, in **one file in the library creator’s cloud**:
`bibliotheque-<id>.json.gz` (gzip-compressed JSON, only filled-in fields are written).
Services: WebDAV/Nextcloud, OneDrive, Google Drive, Dropbox.

## Signing in

“Sign in” opens the service’s **official page** in a restricted built-in browser:
- website: a sign-in window that closes itself once signed in (falls back to a redirect if pop-ups are blocked);
- Android app: a built-in browser tab (Custom Tab), then automatic return to the app.

Users enter nothing: the app IDs are built in by the publisher (see [publisher.md](Publisher-cloud-sign-in) and [google.md](Register-the-app-with-Google)).

| Service | Where | Return addresses |
|---|---|---|
| OneDrive | Azure portal › App registrations; personal and work accounts; `Files.ReadWrite.All` permission | **Single-page application** platform: `https://your-site/oauth/`; **Mobile and desktop applications** platform: `fr.garnajee.bibliotheque://oauth` |
| Google Drive (website) | Google Cloud › Credentials › **Web application** OAuth client; Drive and Picker APIs enabled | origin `https://your-site`, return `https://your-site/oauth/` |
| Google Drive (Android) | **iOS** type client ID (no secret); provided at APK build time (`GOOGLE_NATIVE_CLIENT_ID`) | `com.googleusercontent.apps.<id>:/oauth2redirect` (automatic) |
| Dropbox | App Console › Scoped access; `files.content.read`, `files.content.write`, `sharing.write` | `https://your-site/oauth/` and `fr.garnajee.bibliotheque://oauth` |

While the Google consent screen is in “Testing” mode, add every Google account (yours and your followers’) as a test user.

## Choosing the location

After signing in: official picker (OneDrive, Google Drive) or the built-in browser, which can create folders.
To share, the library must be in a **dedicated folder** (that folder is what gets shared).

## Merging

- Book record (title, authors, shelves, loan…): the most recent version wins.
- Deletion: kept as a “tombstone” so it propagates.
- **Personal data** (`userData`): one entry per profile (`read`, `rating`, reading dates), merged **separately**:
  everyone only changes their own, everyone sees the others’. The average rating is computed from the ratings given.
- **Members**: one entry per profile (nickname, role), merged the same way.
- Conditional write (ETag / revision): on a simultaneous change, read again, merge and retry.

## Profile and nickname

Each install creates a profile: a unique id (never reused) and a free nickname that can be changed at any time
(Settings › My profile). Members appear as `Nickname#A1B2`: several people can share a nickname, the code derived from
the id tells them apart. To be the same person on the phone and the website: Settings › “Use my profile on another device”
(`PRO1.…` code to paste on the other device).

## Sharing a library

1. The creator turns on sync in a dedicated folder.
2. Settings › the library › Share: **Add a follower** (email of the Microsoft/Google/Dropbox account, or Nextcloud username),
   or a Nextcloud **share link** (no account needed). Permissions: read and write, or read only.
3. The creator sends the **invitation code** (`BIB1.…`); the follower pastes it in Settings › Join a shared library.

## Sync file format

```json
{ "app": "bibliotheque", "version": 2, "savedAt": 1765900000000,
  "library": { "id": "…", "name": "…", "updatedAt": 0, "shelves": [], "followers": [],
               "members": { "<profileId>": { "pseudo": "Marie", "role": "owner", "updatedAt": 0 } } },
  "books": [ { "id": "…", "title": "…", "authors": ["…"], "isbn": "…", "updatedAt": 0,
               "userData": { "<profileId>": { "read": true, "rating": 4, "readEnd": "2026-11-02", "updatedAt": 0 } } } ] }
```

Older uncompressed `.json` files are still read; new writes are compressed.

## WebDAV / Nextcloud: “cannot be read by web pages (CORS)” or “Failed to fetch”

A web page may only talk to a server that explicitly allows it (CORS). Nextcloud does not allow it by default, so the
**website** can be blocked while the server itself works fine. The app now tells you which case applies:

| Message | Cause | Fix |
|---|---|---|
| “answers but does not allow web pages to read it (CORS)” | browser restriction | see the three options below |
| “served over https, so the browser refuses http://…” | mixed content | use the `https://` address of your server |
| “cannot be reached” | wrong address, server offline, local address not reachable from this device | check the address |
| “WebDAV credentials refused” | wrong username / app password | create a new app password in Nextcloud › Settings › Security |

Three ways to get past CORS:

1. **Android app**: WebDAV requests are made natively by the phone, CORS does not apply. Nothing to configure.
2. **Docker relay**: in the docker-compose `.env`, set `DAV_PROXY_TARGET=https://cloud.example.com` (several servers:
   comma-separated), then `docker compose up -d`. Requests to these servers go through the BookCraft server; only the
   listed servers can be reached this way.
3. **Allow the site in Nextcloud**: install the **WebAppPassword** app (Nextcloud › Apps), then in its settings add the
   BookCraft site address (e.g. `https://books.example.com`) to the allowed WebDAV origins.
