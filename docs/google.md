# Register the app with Google (Google Books + Google Drive)

Done **once** by the app publisher, with a Google account. Free. Users then only tap “Sign in”.

## 1. Create the project

1. Open <https://console.cloud.google.com/> and sign in.
2. At the top, project menu › **New project** › name “BookCraft” › **Create**, then select it.

## 2. Enable the APIs

**APIs & Services › Library**, search and **Enable**:
- **Books API** (book search);
- **Google Drive API** (sync);
- **Google Picker API** (choosing the folder in Google’s interface).

## 3. API key (Google Books and picker)

1. **APIs & Services › Credentials › Create credentials › API key**.
2. **Edit the key** › *Application restrictions*: “Websites”, add `https://your-site/*` (and `https://localhost/*` for the
   Android app); *API restrictions*: Books API and Google Picker API.
3. Put the key in `app/.env`: `VITE_GOOGLE_BOOKS_KEY=…` (and `GOOGLE_BOOKS_KEY=…` for Docker).

## 4. OAuth consent screen

1. **APIs & Services › OAuth consent screen** (or “Google Auth Platform › Overview › Get started”).
2. App name “BookCraft”, support email, user type **External**.
3. **Data access › Add scopes**: `…/auth/drive` (Google Drive), `email`, `profile`.
4. **Audience › Test users**: add your Gmail address and those of the people you share with.
   (While the app is “In testing”, only these accounts can sign in. To open it to everyone: **Publish app**;
   Google then requires a verification because full Drive access is “restricted”.)

## 5. Client ID for the website

1. **Credentials › Create credentials › OAuth client ID** › type **Web application**.
2. *Authorized JavaScript origins*: `https://your-site` (and `http://localhost:8080` to test Docker locally).
3. *Authorized redirect URIs*: `https://your-site/oauth/` (and `http://localhost:8080/oauth/`).
4. Copy the ID (`….apps.googleusercontent.com`) into `app/.env`: `VITE_GOOGLE_CLIENT_ID=…` (Docker: `GOOGLE_CLIENT_ID=…`).

## 6. Client ID for the Android app

1. **Create credentials › OAuth client ID** › type **iOS** (on purpose: this type allows returning to the app without a secret).
2. *Bundle ID*: `fr.garnajee.bibliotheque`.
3. Copy the ID into `app/.env`: `VITE_GOOGLE_NATIVE_CLIENT_ID=…`, then build the APK with
   `GOOGLE_NATIVE_CLIENT_ID=<same ID> npm run android:apk` (the return address
   `com.googleusercontent.apps.<id>:/oauth2redirect` is configured automatically).

## 7. Rebuild

`npm run build` (website), `npm run android:apk` (app). In Settings › Cloud accounts, Google Drive then shows “Sign in”.
