# Pour l'éditeur de l'app : intégrer les connexions cloud

Les utilisateurs ne saisissent **aucun identifiant** : ils touchent « Se connecter », la page officielle de Microsoft,
Google ou Dropbox s'ouvre dans un navigateur intégré, ils se connectent, et l'app récupère tout en arrière-plan.

Pour cela, l'éditeur (vous) déclare **une seule fois** l'application chez chaque service — c'est obligatoire pour toute app
qui utilise OneDrive ou Google Drive, gratuit, et invisible pour les utilisateurs — puis intègre les identifiants à la construction.

| Service | Où créer l'identifiant | Valeur à mettre dans `app/.env` |
|---|---|---|
| OneDrive | portail Azure › Microsoft Entra ID › Inscriptions d'applications › Nouvelle ; « Comptes dans un annuaire organisationnel et comptes Microsoft personnels » ; plateformes **Application monopage** (`https://votre-site/oauth/`) et **Applications mobiles et de bureau** (`fr.garnajee.bibliotheque://oauth`) ; autorisation déléguée `Files.ReadWrite.All` | `VITE_ONEDRIVE_CLIENT_ID=` (ID d'application) |
| Google Drive (site) | console Google Cloud › API et services › activer **Google Drive API** et **Google Picker API** › Identifiants › ID client OAuth **Application Web** (origine `https://votre-site`, retour `https://votre-site/oauth/`) | `VITE_GOOGLE_CLIENT_ID=` |
| Google Drive (Android) | même projet › ID client OAuth de type **iOS** (identifiant de bundle `fr.garnajee.bibliotheque`) | `VITE_GOOGLE_NATIVE_CLIENT_ID=` (et variable `GOOGLE_NATIVE_CLIENT_ID` à la construction de l'APK) |
| Dropbox | dropbox.com/developers › App Console › Scoped access ; droits `files.content.read`, `files.content.write`, `sharing.write` ; retours `https://votre-site/oauth/` et `fr.garnajee.bibliotheque://oauth` | `VITE_DROPBOX_APP_KEY=` |

Google : l'accès complet au Drive est un droit « restreint ». Tant que l'écran de consentement est en mode « Test », seuls les
comptes ajoutés comme utilisateurs test peuvent se connecter ; pour tout le monde, demandez la validation Google de l'écran de consentement.

Puis reconstruisez : `npm run build` (site) et `npm run android:apk` (APK). Pour Docker, mettez les mêmes valeurs sans le
préfixe `VITE_` dans le `.env` du docker-compose : aucune reconstruction nécessaire.

Tant qu'un identifiant est absent, le service correspondant apparaît « Pas encore disponible dans cette version ».
WebDAV/Nextcloud ne demande aucun identifiant d'éditeur.
