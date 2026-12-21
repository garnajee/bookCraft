# For the app publisher: built-in cloud sign-in

Users enter **no credentials**: they tap “Sign in”, the official Microsoft, Google or Dropbox page opens in a built-in
browser, they sign in, and the app gets everything in the background.

For that, the publisher (you) registers the app **once** with each service — required for any app using OneDrive or
Google Drive, free, and invisible to users — then builds the IDs into the app.

| Service | Where to create the ID | Value for `app/.env` |
|---|---|---|
| OneDrive | Azure portal › Microsoft Entra ID › App registrations › New; “Accounts in any organizational directory and personal Microsoft accounts”; platforms **Single-page application** (`https://your-site/oauth/`) and **Mobile and desktop applications** (`fr.garnajee.bibliotheque://oauth`); delegated permission `Files.ReadWrite.All`; “Allow public client flows” = Yes | `VITE_ONEDRIVE_CLIENT_ID=` (Application ID) |
| Google Drive (website) | Google Cloud console › APIs & Services › enable **Google Drive API** and **Google Picker API** › Credentials › **Web application** OAuth client ID (origin `https://your-site`, redirect `https://your-site/oauth/`) | `VITE_GOOGLE_CLIENT_ID=` |
| Google Drive (Android) | same project › **iOS** type OAuth client ID (bundle ID `fr.garnajee.bibliotheque`) | `VITE_GOOGLE_NATIVE_CLIENT_ID=` (and the `GOOGLE_NATIVE_CLIENT_ID` variable when building the APK) |
| Dropbox | dropbox.com/developers › App Console › Scoped access; `files.content.read`, `files.content.write`, `sharing.write`; redirects `https://your-site/oauth/` and `fr.garnajee.bibliotheque://oauth` | `VITE_DROPBOX_APP_KEY=` |

Google: full Drive access is a “restricted” scope. While the consent screen is in “Testing” mode, only accounts added as
test users can sign in; to open it to everyone, ask Google to verify the consent screen.

Then rebuild: `npm run build` (website) and `npm run android:apk` (APK). For Docker, put the same values without the
`VITE_` prefix in the docker-compose `.env`: no rebuild needed.

While an ID is missing, the matching service shows “Not available in this version yet”.
WebDAV/Nextcloud needs no publisher ID. Step by step for Google: [google.md](Register-the-app-with-Google).
