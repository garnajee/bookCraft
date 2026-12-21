# BookCraft — Bibliothèque

Catalogue de livres inspiré de Book Catalogue : site web (Docker) et app Android identiques, interface façon Samsung One UI,
couvertures, livres tendances, import/export, synchronisation gratuite sur votre propre cloud et bibliothèques partagées.

## Utiliser l'app
- [[Import et export|Import-et-export]] : CSV, Excel, Book Catalogue, Goodreads, liste d'ISBN, ebooks, sauvegarde
- [[Calibre]] : exporter sa bibliothèque Calibre, réimporter dans Calibre
- [[Format SQLite|Format-SQLite]] : base de données attendue
- [[Synchronisation et partage|Synchronisation-et-partage]] : cloud, profils, pseudo, lectures et notes par membre
- [[Métadonnées et couvertures|Metadonnees-et-couvertures]] : sources, vérification, cache

## Pour l'éditeur
- [[Connexions cloud (OneDrive, Google Drive, Dropbox)|Editeur-connexions-cloud]]
- [[Enregistrer l'app chez Google|Enregistrer-l-app-chez-Google]]
- [[Notifications]] : envoyer un message signé, annonce automatique des nouvelles versions

## Installer
- Site web : `npm install && npm run build`, puis servir `dist/` (ex. `npx serve -s dist`)
- Docker : `cp .env.example .env`, remplir, puis `docker compose up -d --build` → http://localhost:8080
- Android : `npm run android:apk` (Android Studio requis), APK dans `android/app/build/outputs/apk/debug/`
