# Bibliothèque

Catalogue de livres (inspiré de Book Catalogue) avec interface façon One UI, couvertures, livres tendances,
import/export (CSV, Excel/ODS, Book Catalogue, Calibre, liste d'ISBN, SQLite, JSON, ebooks) et synchronisation
gratuite sur votre propre cloud : WebDAV/Nextcloud, OneDrive, Google Drive, Dropbox. Une bibliothèque peut être partagée
avec des abonnés : le fichier reste sur le cloud de son créateur.

Le site web et l'app Android partagent le même code. Documentation détaillée (formats d'import, Calibre, SQLite,
synchronisation, partage, notifications) : dossier [`docs/`](docs/README.md).

## Site web (sans Docker)

```sh
npm install
npm run build
npx serve -s dist
```

Le dossier à servir est `dist/` (n'importe quel serveur web statique, avec renvoi vers `index.html`).
Ouvrir `dist/index.html` directement depuis le disque ne fonctionne pas.

La clé Google Books se met dans `.env` (`VITE_GOOGLE_BOOKS_KEY=...`) ou dans l'app : Réglages › Identifiants des services.
Pensez à restreindre la clé à l'adresse de votre site dans la console Google Cloud (restriction « Sites web »).

## Docker

```sh
cp .env.example .env    # puis remplir les valeurs
docker compose up -d --build
```

Le site est ensuite sur http://localhost:8080. Variables (fichier `.env`) :

| Variable | Rôle |
|---|---|
| `GOOGLE_BOOKS_KEY` | Clé API Google Books (obligatoire : Google refuse les recherches sans clé) |
| `ONEDRIVE_CLIENT_ID` | ID d'application Microsoft (portail Azure › Inscriptions d'applications, plateforme « Application monopage (SPA) », comptes personnels et professionnels, autorisation `Files.ReadWrite.All`) |
| `GOOGLE_CLIENT_ID` | ID client OAuth « Application Web » (API Google Drive et Google Picker activées) |
| `DROPBOX_APP_KEY` | App key Dropbox (Scoped access : files.content.read/write, sharing.write) |
| `GOOGLE_NATIVE_CLIENT_ID` | ID client Google de type iOS, pour la connexion Google Drive dans l'app Android |
| `DOCS_URL` | Adresse de la documentation publiée (ex. `https://github.com/<compte>/<depot>/blob/main`) : ajoute un lien dans les aides (i) |
| `NOTIFICATIONS_URL` | Flux de notifications JSON (par défaut `/notifications.json` du site, voir docs/notifications.md) |
| `DAV_PROXY_TARGET` | Adresse de votre Nextcloud (ex. `https://cloud.exemple.fr`) si le navigateur est bloqué par CORS : les requêtes WebDAV passent alors par le serveur Docker |

Adresses de retour à déclarer : `https://votre-domaine/oauth/` (site) et `fr.garnajee.bibliotheque://oauth` (app Android, OneDrive et Dropbox). Détails : docs/synchronisation-partage.md.
Les connexions OneDrive/Google demandent un site en HTTPS (ou `http://localhost`).

Google Drive : l'accès complet au Drive est un droit « restreint ». Tant que l'écran de consentement Google est en mode « test »,
ajoutez votre compte Google et celui de chaque abonné comme « utilisateurs test », sinon Google affiche « accès bloqué ».

## Android

```sh
npm run android:apk      # construit le site puis l'APK de debug
```

Il faut Android Studio (Java 21 fourni par Android Studio : `JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`).
L'APK est dans `android/app/build/outputs/apk/debug/`. Vous pouvez aussi installer le site comme une application
depuis Chrome (« Ajouter à l'écran d'accueil »).

Dans l'app Android, la connexion s'ouvre dans un onglet de navigateur intégré (Custom Tab) puis revient dans l'app.
Pour Google Drive, construisez l'APK avec `GOOGLE_NATIVE_CLIENT_ID=<id client iOS> npm run android:apk` et mettez le même ID
dans `app/.env` (`VITE_GOOGLE_NATIVE_CLIENT_ID`). Les identifiants sont intégrés à la construction : les utilisateurs n'ont rien
à saisir (voir [docs/editeur.md](docs/editeur.md) et [docs/google.md](docs/google.md)). Wiki : https://github.com/garnajee/bookCraft/wiki

## Partage d'une bibliothèque

1. Le propriétaire active la synchronisation (Réglages › la bibliothèque › Synchronisation cloud) dans un dossier dédié.
2. Partage › Ajouter un abonné : l'accès au dossier est donné à son compte (e-mail Microsoft/Google/Dropbox ou utilisateur Nextcloud), ou par lien public Nextcloud.
3. Le propriétaire envoie le code d'invitation ; l'abonné le colle dans Réglages › Rejoindre une bibliothèque partagée.

Chaque modification est fusionnée livre par livre (la plus récente gagne).
