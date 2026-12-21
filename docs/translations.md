# Languages and translations

The interface is available in **English** and **French**. By default it follows the device language; it can be forced in
**Settings › Language** (System / English / Français).

## Files

| File | Content |
|---|---|
| `locales/en-US.json` | English texts |
| `locales/fr-FR.json` | French texts |

Each entry is `"English text": "translation"`: the key is the English text used in the code (`tx("…")` in `src/`).
`{0}`, `{1}`… are values inserted by the app (book title, number…): keep them in the translation, in any order.

## Fixing or adding a translation

1. Edit the value in `locales/fr-FR.json` (or `en-US.json` to reword the English text without touching the code).
2. Rebuild (`npm run build`, `npm run android:apk`) — or push to `main` / tag a version: the CI rebuilds the APK and the
   Docker image.

## Adding a language

1. Copy `locales/en-US.json` to `locales/<code>.json` (e.g. `de-DE.json`) and translate the values.
2. In `src/i18n.js`, import the file, add it to `DICTS` and to `LANGUAGES` (e.g. `['de-DE', 'Deutsch']`).

A key missing from a language falls back to English.
