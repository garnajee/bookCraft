# Enregistrer l'app auprès de Google (Google Books + Google Drive)

À faire **une seule fois** par l'éditeur de l'app, avec un compte Google. Gratuit. Les utilisateurs n'auront ensuite qu'à
toucher « Se connecter ».

## 1. Créer le projet

1. Ouvrez <https://console.cloud.google.com/> et connectez-vous.
2. En haut, menu des projets › **Nouveau projet** › nom « Bibliothèque » › **Créer**, puis sélectionnez-le.

## 2. Activer les API

**API et services › Bibliothèque**, cherchez puis **Activer** :
- **Books API** (recherche de livres) ;
- **Google Drive API** (synchronisation) ;
- **Google Picker API** (choix du dossier dans l'interface Google).

## 3. Clé API (Google Books et sélecteur)

1. **API et services › Identifiants › Créer des identifiants › Clé API**.
2. **Modifier la clé** › *Restrictions relatives aux applications* : « Sites web », ajoutez `https://votre-site/*`
   (et `https://localhost/*` pour l'app Android) ; *Restrictions relatives aux API* : Books API et Google Picker API.
3. Mettez la clé dans `app/.env` : `VITE_GOOGLE_BOOKS_KEY=…` (et `GOOGLE_BOOKS_KEY=…` pour Docker).

## 4. Écran de consentement OAuth

1. **API et services › Écran de consentement OAuth** (ou « Google Auth Platform › Présentation › Commencer »).
2. Nom de l'app « Bibliothèque », e-mail d'assistance, type d'utilisateurs **Externe**.
3. **Accès aux données › Ajouter des champs d'application** : `…/auth/drive` (Google Drive), `email`, `profile`.
4. **Audience › Utilisateurs test** : ajoutez votre adresse Gmail et celles des personnes avec qui vous partagez.
   (Tant que l'app est « En test », seuls ces comptes peuvent se connecter. Pour l'ouvrir à tous : **Publier l'application**,
   Google demande alors une vérification car le droit Drive complet est « restreint ».)

## 5. ID client pour le site web

1. **Identifiants › Créer des identifiants › ID client OAuth** › type **Application Web**.
2. *Origines JavaScript autorisées* : `https://votre-site` (et `http://localhost:8080` pour tester avec Docker en local).
3. *URI de redirection autorisés* : `https://votre-site/oauth/` (et `http://localhost:8080/oauth/`).
4. Copiez l'ID (`….apps.googleusercontent.com`) dans `app/.env` : `VITE_GOOGLE_CLIENT_ID=…` (Docker : `GOOGLE_CLIENT_ID=…`).

## 6. ID client pour l'app Android

1. **Créer des identifiants › ID client OAuth** › type **iOS** (c'est voulu : ce type accepte le retour vers l'app sans secret).
2. *ID du bundle* : `fr.garnajee.bibliotheque`.
3. Copiez l'ID dans `app/.env` : `VITE_GOOGLE_NATIVE_CLIENT_ID=…`, puis construisez l'APK avec
   `GOOGLE_NATIVE_CLIENT_ID=<le même ID> npm run android:apk` (l'adresse de retour
   `com.googleusercontent.apps.<id>:/oauth2redirect` est configurée automatiquement).

## 7. Reconstruire

`npm run build` (site), `npm run android:apk` (app). Dans Réglages › Comptes cloud, Google Drive affiche alors
« Se connecter ».
