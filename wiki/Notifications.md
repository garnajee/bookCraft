# In-app notifications

Notification centre: bell icon (Library, Trending, Settings). A short banner shows when a notification arrives;
they stay on the device. The app checks when it opens and then every 3 hours.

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

Nothing to send: publish a GitHub *release* (or push a `v1.2.0` tag). Apps compare it with their own version
(`version` in `package.json`) and notify. If an `.apk` file is attached to the release, the notification says so.
The GitHub API without an account is limited to 60 requests per hour per IP address; the app checks only every 3 hours.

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
