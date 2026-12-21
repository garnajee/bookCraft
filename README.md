# BookCraft

Book catalogue inspired by Book Catalogue, with a Samsung One UI–style interface, covers, trending books,
import/export (CSV, Excel/ODS, Book Catalogue, Calibre, ISBN list, SQLite, JSON, ebooks) and free sync to your own
cloud: WebDAV/Nextcloud, OneDrive, Google Drive, Dropbox. A library can be shared with followers: the file stays in its
creator’s cloud, and each member keeps their own reading status and ratings.

The website and the Android app share the same code. Detailed documentation: [`docs/`](docs/README.md) and the
[wiki](https://github.com/garnajee/bookCraft/wiki).

## Website (without Docker)

```sh
npm install
npm run build
npx serve -s dist
```

Serve the `dist/` folder with any static web server (with fallback to `index.html`).
Opening `dist/index.html` straight from disk does not work.

The Google Books key goes in `.env` (`VITE_GOOGLE_BOOKS_KEY=...`); Google refuses keyless requests.
Restrict the key to your site’s address in the Google Cloud console (“Websites” restriction).

## Docker

```sh
cp .env.example .env    # then fill in the values
docker compose pull     # ready-made image ghcr.io/garnajee/bookcraft (or: docker compose up -d --build)
docker compose up -d
```

The site is then at http://localhost:8080. Variables (`.env` file):

| Variable | Purpose |
|---|---|
| `GOOGLE_BOOKS_KEY` | Google Books API key (required: Google refuses keyless searches) |
| `ONEDRIVE_CLIENT_ID` | Microsoft application ID (see [docs/publisher.md](docs/publisher.md)) |
| `GOOGLE_CLIENT_ID` | “Web application” OAuth client ID (Drive and Picker APIs enabled, see [docs/google.md](docs/google.md)) |
| `GOOGLE_NATIVE_CLIENT_ID` | iOS-type Google client ID, for Google Drive sign-in in the Android app |
| `DROPBOX_APP_KEY` | Dropbox app key (Scoped access: files.content.read/write, sharing.write) |
| `GITHUB_REPO` | GitHub repository (`garnajee/bookCraft`): automatic new-version notice and author messages |
| `NOTIFY_PUBLIC_KEY` | Public key printed by `node scripts/notify.mjs init` (only signed messages are shown) |
| `DOCS_URL` | Address of the published documentation, used by the (i) help buttons |
| `NOTIFICATIONS_URL` | JSON notification feed (default `/notifications.json` of the site, see [docs/notifications.md](docs/notifications.md)) |
| `DAV_PROXY_TARGET` | Your Nextcloud address(es), comma-separated (e.g. `https://cloud.example.com`), when the browser is blocked by CORS: WebDAV requests then go through the Docker server (only these servers). The Android app does not need it. See [docs/sync-and-sharing.md](docs/sync-and-sharing.md) |

Return addresses to register: `https://your-domain/oauth/` (website) and `fr.garnajee.bibliotheque://oauth`
(Android app, OneDrive and Dropbox). OneDrive/Google sign-in requires HTTPS (or `http://localhost`).

## Android

```sh
npm run android:apk      # builds the website then the debug APK
```

Requires Android Studio (Java 21 shipped with Android Studio: `JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`).
The APK is in `android/app/build/outputs/apk/debug/`. The website can also be installed as an app from Chrome
(“Add to Home screen”).

In the Android app, sign-in opens in a built-in browser tab (Custom Tab) and comes back to the app. Barcode scanning uses
the native Google ML Kit reader. For Google Drive, build the APK with `GOOGLE_NATIVE_CLIENT_ID=<iOS client id> npm run android:apk`
and put the same ID in `app/.env` (`VITE_GOOGLE_NATIVE_CLIENT_ID`). IDs are built in at build time: users have nothing to enter.

## Sharing a library

1. The owner turns on sync (Settings › the library › Cloud sync) in a dedicated folder.
2. Share › Add a follower: the follower’s account (Microsoft/Google/Dropbox email or Nextcloud user) gets access to the folder,
   or a public Nextcloud link is created.
3. The owner sends the invitation code; the follower pastes it in Settings › Join a shared library.

Changes are merged book by book (the most recent wins); read status and ratings are merged per member.

## Releases

Pushing a `v1.2.3` tag builds the signed APK (attached to a GitHub release) and the Docker image
`ghcr.io/garnajee/bookcraft:1.2.3` automatically. See [docs/releases.md](docs/releases.md).

## Languages

English and French (Settings › Language, system language by default). Texts are in `locales/en-US.json` and
`locales/fr-FR.json`; see [docs/translations.md](docs/translations.md).

## Notifications

`node scripts/notify.mjs send "Title" "Message"` publishes a signed message to every app; new GitHub releases are
announced automatically. See [docs/notifications.md](docs/notifications.md).
