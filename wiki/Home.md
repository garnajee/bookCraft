# BookCraft

Book catalogue inspired by Book Catalogue: identical website (Docker) and Android app, Samsung One UI–style interface,
covers, trending books, import/export, free sync to your own cloud and shared libraries.

## Using the app
- [[Import and export|Import-and-export]]: CSV, Excel, Book Catalogue, Goodreads, ISBN list, ebooks, backup
- [[Calibre]]: export your Calibre library, import back into Calibre
- [[SQLite format|SQLite-format]]: expected database
- [[Sync and sharing|Sync-and-sharing]]: cloud, profiles, nicknames, per-member reading and ratings
- [[Metadata and covers|Metadata-and-covers]]: sources, checks, cache, cover cropping

## For the publisher
- [[Built-in cloud sign-in (OneDrive, Google Drive, Dropbox)|Publisher-cloud-sign-in]]
- [[Register the app with Google|Register-the-app-with-Google]]
- [[Notifications]]: send a signed message, automatic new-version notice
- [[Releases]]: automatic Android APK and Docker image (GitHub Actions)
- [[Translations]]: English / French, translation files

## Install
- Website: `npm install && npm run build`, then serve `dist/` (e.g. `npx serve -s dist`)
- Docker: `cp .env.example .env`, fill it in, then `docker compose pull && docker compose up -d` → http://localhost:8080 (image `ghcr.io/garnajee/bookcraft`)
- Android: download the APK from the [releases](https://github.com/garnajee/bookCraft/releases), or build it with `npm run android:apk` (Android Studio required)
