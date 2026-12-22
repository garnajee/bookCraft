# Releases: Android APK and Docker image

Two GitHub Actions workflows build everything automatically (`.github/workflows/`).

| Workflow | When | Result |
|---|---|---|
| **Android APK** (`android.yml`) | push to `main`, `v*` tag, manual run | `BookCraft-<version>.apk`; for a tag, attached to a GitHub release |
| **Docker image** (`docker.yml`) | push to `main`, `v*` tag, manual run | `ghcr.io/garnajee/bookcraft` image (amd64 + arm64) |

## Publishing a version

```sh
# 1. set the version in package.json (optional: the tag is what counts)
npm version 1.2.0 --no-git-tag-version
git commit -am "Version 1.2.0"
# 2. tag and push
git tag v1.2.0
git push origin main v1.2.0
```

Then:
- the APK `BookCraft-1.2.0.apk` (version name `1.2.0`, version code `1020099`) is attached to the **1.2.0 release**;
- the Docker image is published as `ghcr.io/garnajee/bookcraft:1.2.0`, `:1.2`, `:1` and `:latest`;
- installed apps see the new release and show “New version 1.2.0 available” (see [notifications.md](Notifications)).

Pushes to `main` without a tag produce a test APK `<version>-build.<run number>` (workflow artifact, kept 90 days)
and the `:main` / `:latest` Docker image.

## Version numbers

- **versionName**: the tag without the `v` (`v1.2.3` → `1.2.3`), or `<package.json version>-build.<run>` on `main`.
- **versionCode**: `(major × 10000 + minor × 100 + patch) × 100 + 99` for a release, `+ run number` on `main`,
  so a release is always higher than the test builds of the same version and Android accepts it as an update.
- The website and Docker image use the same version (`package.json` is updated by the workflow before building).

## Signing the APK (required for releases)

Android only installs an update if it is signed with the **same key** as the installed app. Without a key, the workflow
signs with a temporary debug key, different at every build, so the APK cannot be installed over the previous one.
That is why a `v*` tag **fails on purpose** when `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` or
`ANDROID_KEY_ALIAS` is missing: no unusable release is published. Builds from `main` and manual runs still produce a
debug-signed APK (with a warning), only good for a fresh install. After a signed build, the job log prints the
certificate SHA-256 fingerprint, so you can check that two releases share the same key.

Create a key once (keep the file and passwords safe, they cannot be recovered):

```sh
keytool -genkeypair -v -keystore bookcraft.jks -alias bookcraft -keyalg RSA -keysize 2048 -validity 10000
base64 -i bookcraft.jks | pbcopy        # macOS: copies the base64 text (Linux: base64 -w0 bookcraft.jks)
```

Repository › **Settings › Secrets and variables › Actions › New repository secret**:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the base64 text of `bookcraft.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `bookcraft` |
| `ANDROID_KEY_PASSWORD` | the key password (if different) |

Optional secrets, built into the website and APK: `VITE_GOOGLE_BOOKS_KEY`, `VITE_ONEDRIVE_CLIENT_ID`,
`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_NATIVE_CLIENT_ID`, `VITE_DROPBOX_APP_KEY`, `VITE_NOTIFY_PUBLIC_KEY`
(see [publisher.md](Publisher-cloud-sign-in)). The Docker image does not need them: it reads its settings at run time.

## "App not installed" when updating

Cause: the new APK is signed with a different key than the installed app. Versions up to 1.2.1 were signed with
temporary keys, so moving from them to the first properly signed version requires **one** uninstall, which deletes the
local data: set up cloud sync and sync first. Later updates install normally over the previous version.

## Using the Docker image

```sh
cp .env.example .env     # fill in the values
docker compose pull
docker compose up -d     # http://localhost:8080
```

`docker compose up -d --build` builds the image locally instead. The first time, check the package visibility in
GitHub › your profile › **Packages › bookcraft › Package settings** (set it to *Public* to pull without signing in).
