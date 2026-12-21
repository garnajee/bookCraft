# Synchronisation, partage et profils

## Où sont les données

Sur l'appareil (IndexedDB du navigateur ou de l'app) et, si la synchronisation est activée, dans **un fichier sur le cloud du
créateur de la bibliothèque** : `bibliotheque-<id>.json.gz` (JSON compressé gzip, seuls les champs renseignés sont écrits).
Services : WebDAV/Nextcloud, OneDrive, Google Drive, Dropbox.

## Connexion aux services

« Se connecter » ouvre la **page officielle** du service dans un navigateur restreint intégré :
- site web : une fenêtre de connexion qui se ferme seule une fois connecté (repli : redirection si les pop-up sont bloquées) ;
- app Android : un onglet de navigateur intégré (Custom Tab), puis retour automatique dans l'app.

Il faut une fois, gratuitement, déclarer l'application chez chaque service :

| Service | Où | Adresses de retour |
|---|---|---|
| OneDrive | portail Azure › Inscriptions d'applications ; comptes personnels et professionnels ; autorisation `Files.ReadWrite.All` | plateforme **Application monopage** : `https://votre-site/oauth/` ; plateforme **Applications mobiles et de bureau** : `fr.garnajee.bibliotheque://oauth` |
| Google Drive (site) | Google Cloud › Identifiants › ID client **Application Web** ; API Drive et Picker activées | origine `https://votre-site`, retour `https://votre-site/oauth/` |
| Google Drive (Android) | ID client de type **iOS** (sans secret) ; à fournir à la construction de l'APK (`GOOGLE_NATIVE_CLIENT_ID`) et dans Réglages | `com.googleusercontent.apps.<id>:/oauth2redirect` (automatique) |
| Dropbox | App Console › Scoped access ; `files.content.read`, `files.content.write`, `sharing.write` | `https://votre-site/oauth/` et `fr.garnajee.bibliotheque://oauth` |

Tant que l'écran de consentement Google est en mode « test », ajoutez chaque compte Google (le vôtre et ceux des abonnés)
comme utilisateur test.

## Choix de l'emplacement

Après connexion : sélecteur officiel (OneDrive, Google Drive) ou explorateur intégré, avec création de dossier.
Pour partager, la bibliothèque doit être dans un **dossier dédié** (c'est ce dossier qui est partagé).

## Fusion

- Fiche du livre (titre, auteurs, étagères, prêt…) : la version la plus récente gagne.
- Suppression : conservée sous forme de « pierre tombale » pour se propager.
- **Données personnelles** (`userData`) : une entrée par profil (`lu`, `note`, dates de lecture) fusionnée **séparément** :
  chacun ne modifie que la sienne, tout le monde voit celles des autres. La note moyenne est calculée sur les notes données.
- **Membres** : une entrée par profil (pseudo, rôle), fusionnée de la même façon.
- Écriture conditionnelle (ETag / révision) : en cas de modification simultanée, relecture, fusion et nouvel essai.

## Profil et pseudo

Chaque installation crée un profil : un identifiant unique (jamais réutilisé) et un pseudo libre, modifiable à volonté
(Réglages › Mon profil). Les membres apparaissent sous la forme `Pseudo#A1B2` : plusieurs personnes peuvent avoir le même
pseudo, le code issu de l'identifiant les distingue. Pour être la même personne sur le téléphone et sur le site :
Réglages › « Utiliser mon profil sur un autre appareil » (code `PRO1.…` à coller sur l'autre appareil).

## Partager une bibliothèque

1. Le créateur active la synchronisation dans un dossier dédié.
2. Réglages › la bibliothèque › Partager : **Ajouter un abonné** (e-mail du compte Microsoft/Google/Dropbox, ou utilisateur Nextcloud),
   ou **lien de partage** Nextcloud (sans compte). Droits : lecture et écriture, ou lecture seule.
3. Le créateur envoie le **code d'invitation** (`BIB1.…`) ; l'abonné le colle dans Réglages › Rejoindre une bibliothèque partagée.

## Format du fichier synchronisé

```json
{ "app": "bibliotheque", "version": 2, "savedAt": 1765900000000,
  "library": { "id": "…", "name": "…", "updatedAt": 0, "shelves": [], "followers": [],
               "members": { "<idProfil>": { "pseudo": "Marie", "role": "owner", "updatedAt": 0 } } },
  "books": [ { "id": "…", "title": "…", "authors": ["…"], "isbn": "…", "updatedAt": 0,
               "userData": { "<idProfil>": { "read": true, "rating": 4, "readEnd": "2026-11-02", "updatedAt": 0 } } } ] }
```

Les anciens fichiers `.json` non compressés sont toujours lus ; les nouvelles écritures sont compressées.
