# In-app notifications

Notification centre: bell icon (Library, Trending, Settings). A short banner shows when a notification arrives;
they stay on the device. The app checks when it opens and then every hour.

Three sources:

1. **Local events**: new books received through sync, cloud sign-in needed again, import finished.
2. **Messages from the author**, sent with the `scripts/notify.mjs` script (below).
3. **New version**: the app asks GitHub (latest *release*, otherwise latest `vX.Y.Z` *tag*) and shows
   “New version X available” with the release link when it is newer than the installed version.

## One-time setup

1. Create the key pair:
   ```sh
   node scripts/notify.mjs init
   ```
   - the **private key** is written to `scripts/notify-private.pem` (secret, ignored by git: back it up);
   - the **public key** is printed: put `VITE_NOTIFY_PUBLIC_KEY=…` in `app/.env` (app/APK build)
     and `NOTIFY_PUBLIC_KEY=…` in the Docker `.env`.
2. In `scripts/notify.env` (created by `init`, ignored by git):
   - `GITHUB_REPO=garnajee/bookCraft`
   - `GITHUB_TOKEN=`: a *fine-grained* GitHub token (github.com › Settings › Developer settings › Personal access tokens ›
     Fine-grained), limited to this repository, with **Contents: Read and write**.

With a public key configured, the app **only shows messages signed** with your private key: nobody else can send a
notification, even by editing the file.

## Sending a message

```sh
node scripts/notify.mjs send "Title" "Message text"
node scripts/notify.mjs send "Maintenance" "Google sync will be down on Sunday" --link https://example.com
node scripts/notify.mjs send "New feature" "Try the trending page" --link /trending --min 1.1.0
node scripts/notify.mjs list
node scripts/notify.mjs remove <id>
```

The script adds the signed message to `public/notifications.json` in the GitHub repository (one commit through the API).
The app reads that file from `raw.githubusercontent.com` (a few minutes of GitHub cache) and from the website’s own
`/notifications.json`. Without `GITHUB_TOKEN`, the local file is modified (redeploy it, for example in the Docker image).

Options: `--link` (external address or app screen: `/`, `/trending`, `/settings`…), `--id` (stable id),
`--min` / `--max` (target only some app versions). A message already received is never shown again.

## Announcing a new version

Nothing to send: publish a GitHub *release* (pushing a `v1.2.0` tag does it automatically, see [releases.md](releases.md)).
The app checks GitHub at startup, every hour and each time it comes back to the foreground, and compares the release with
its own version (`version` in `package.json`). When a newer version exists:

- a notification “New version X available” appears in the notification centre (with a short banner);
- an **update banner** shows download progress, installation status and retry/permission controls;
- tapping an update notification opens Settings; it never starts downloading or installing by itself. Use **Update** to confirm;
- on Android, the notification/banner is retained, but **nothing is downloaded or installed until the user taps Update**. The APK is then fetched from the configured GitHub repository (default `garnajee/bookCraft`) into private temporary storage;
- the updater checks the asset size/digest when provided, the package name, the installed signing certificate and
  the incoming version. It rejects a different signing key or a downgrade;
- the APK is copied into an Android `PackageInstaller` session, then the private download is deleted. Nothing is
  saved in the public Downloads folder, and failures/cancellations clean up staged sessions;
- Android may require the one-time “Install unknown apps” permission. On supported Android versions, self-updates
  can install without an extra confirmation after that authorization; otherwise the official installer asks for
  confirmation. No root or Shizuku is required;
- after an approved download, installation waits while editing a book, adding books, importing, sharing or connecting an account;
- on the website, **View** opens the release page. Settings › **Check for updates** checks immediately.

Approval applies only to the selected release and the current app session. Restarting the app, returning to it, receiving a notification or restoring an APK already downloaded does not approve installation. Old automatic-update preferences are ignored. Android permission resumption also requires a request made by the user in the current native session.

The first installation of a version containing this updater must still use the previous installation method;
subsequent updates can use the integrated flow.
After an update, a notification “BookCraft was updated to version X” is shown once at the next launch. Stale “New version X
available” notifications (X already installed) are removed automatically.

The GitHub API without an account is limited to 60 requests per hour per IP address; automatic checks stay at one per hour.

## File format

```json
{
  "items": [
    { "id": "2027-01-05-ab12cd", "date": "2027-01-05", "title": "Title", "body": "Text",
      "link": "/trending", "minVersion": "1.1.0", "sig": "<base64 signature>" }
  ]
}
```

Signature: ECDSA P-256 / SHA-256 (raw r‖s format, base64) of the text
`id⏎date⏎title⏎body⏎link⏎minVersion⏎maxVersion` (missing fields = empty).
