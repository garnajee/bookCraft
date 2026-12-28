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
Nextcloud QR invitations share **only the library file**. Other providers share the containing folder, which must be dedicated to the library.

### A library already exists in the folder

Before the first sync, the app looks in the chosen folder for other BookCraft sync files (`bibliotheque-*.json.gz`, or older `.json`; backups are ignored). If it finds one, it asks:

- **Use this library**: the file is adopted for future syncs. This device’s library takes the id of the remote one (so the file name, invitation codes and other devices keep working), and the remote books, members and shelves are imported. Books already on this device are **kept** and merged into it at the next sync (nothing is lost); local shelves are added. You are the owner if the file’s owner is your account, a follower otherwise.
- **Start fresh**: the existing file is **renamed** as a backup (`bibliotheque-xxxx.backup-YYYYMMDD-HHMM.json.gz`, still readable with “Find a library in my cloud”), then a new sync file is created. “Delete it and start fresh” removes it for good, after a confirmation.
- **Cancel**: nothing changes.

With several files, tap the one to act on. No question is asked when the folder already contains this library’s own file (existing sync, reconnecting).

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

### Nextcloud / compatible ownCloud: join by QR, without an account

1. The owner configures WebDAV/Nextcloud and enables sync for the library.
2. Settings › the library › Share › **Create a QR invitation**. Enter a name for this access (for example “Marie’s phone”) and select read/write or read-only.
3. The other person opens **Join a shared library**, scans the QR and taps **Join the library**. They need no Nextcloud account or WebDAV configuration. Pasting the `BIB1.…` code also works.

Each invitation creates a separate password-protected public share of **only the library file**, using the server’s OCS API. It grants no access to the owner’s account, other libraries or folders. Give each person their own QR code; anyone holding a copy can use that particular access.

The owner controls each access separately:

- **Pause** changes the share password on Nextcloud, stopping requests with the invitation’s credentials.
- **Resume** restores those credentials: the same QR works again, without rescanning.
- **Revoke** deletes the server share permanently. The old QR no longer works; a new invitation is needed.
- A revoked row can then be removed from the list. An unsuccessful server operation never appears as a successful revocation.

The app checks access during sync. A rejected access becomes read-only locally and shows its unavailable status. Automatic retries stop after an access refusal to avoid triggering Nextcloud’s IP-based protection. After the owner resumes access, use **Sync now** to recover without rescanning. Books previously downloaded remain on the device; revocation cannot erase an existing copy.

Read-only invitations never upload the database. Personal reading/ratings can be kept locally, but are not published by a read-only access. A missing remote file is never recreated by a follower.

Invitation tokens/passwords and pause/resume administration state are stored only in the owner’s local sync configuration and in the recipient’s invitation/configuration, never in the shared database. The owner’s WebDAV password is never included in an invitation. Keep the owner app’s data to retain QR redisplay and pause/resume controls; restored owner devices can revoke listed shares with their original Nextcloud account. Active accesses must be revoked before moving/disconnecting sync or deleting the owner’s local library.

A plain WebDAV server without a compatible OCS sharing API can still synchronize, but cannot create or manage these invitations. Nextcloud must allow password-protected public shares and editing for write access. On Android requests are native; on the website, CORS or the Docker relay must allow the owner’s Nextcloud server (see below). No Docker address is required on Android.

### Other providers and older invitations

Microsoft/Google/Dropbox invites still use the recipient’s cloud account and the existing folder sharing flow. Existing `BIB1.…` codes remain readable. New Nextcloud invitations use the same QR format, with restricted public DAV credentials.

## Multiple library owners

When several profiles are already registered as owners, **Sharing › Members** lets an owner remove another owner. Followers cannot do so, and a public QR invitation or importing an owner’s profile ID does not grant owner administration rights. Removing yourself or leaving no owner is refused.

The removal is synchronized as a persistent membership tombstone. Updated apps stop that profile’s future syncs and keep downloaded books locally in read-only mode. Offline nickname changes and older local member lists cannot recreate the owner. If uploading the removal fails, the local owner row is restored and an error is shown.

This controls membership within BookCraft. It does not revoke a separate Nextcloud account or credentials shared outside the app; those must be revoked at the cloud provider. Devices using this feature must run a version supporting owner removal. Individual public share links remain managed separately using their pause/revoke controls.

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
