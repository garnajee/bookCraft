# Notifications internes

Centre de notifications : icône cloche (Bibliothèque, Tendances, Réglages). Un bandeau bref s'affiche à l'arrivée d'une
notification ; elles restent sur l'appareil. L'app vérifie à l'ouverture puis toutes les 3 heures.

Trois sources :

1. **Évènements locaux** : nouveaux livres reçus par synchronisation, reconnexion cloud nécessaire, import terminé.
2. **Messages de l'auteur**, envoyés avec le script `scripts/notify.mjs` (ci-dessous).
3. **Nouvelle version** : l'app interroge GitHub (dernière *release*, sinon dernier *tag* `vX.Y.Z`) et affiche
   « Nouvelle version X disponible » avec le lien de la release si elle est plus récente que la version installée.

## Configurer une fois

1. Créez la paire de clés :
   ```sh
   node scripts/notify.mjs init
   ```
   - la **clé privée** est écrite dans `scripts/notify-private.pem` (secrète, ignorée par git : sauvegardez-la) ;
   - la **clé publique** est affichée : mettez `VITE_NOTIFY_PUBLIC_KEY=…` dans `app/.env` (construction de l'app/APK)
     et `NOTIFY_PUBLIC_KEY=…` dans le `.env` Docker.
2. Dans `scripts/notify.env` (créé par `init`, ignoré par git) :
   - `GITHUB_REPO=compte/depot`
   - `GITHUB_TOKEN=` : jeton GitHub *fine-grained* (github.com › Settings › Developer settings › Personal access tokens ›
     Fine-grained), limité à ce dépôt, droit **Contents : Read and write**.
3. Dans l'app : `VITE_GITHUB_REPO=compte/depot` dans `app/.env` (ou `GITHUB_REPO` pour Docker).

Avec une clé publique configurée, l'app **n'affiche que les messages signés** par votre clé privée : personne d'autre ne
peut envoyer de notification, même en modifiant le fichier.

## Envoyer un message

```sh
node scripts/notify.mjs send "Titre" "Texte du message"
node scripts/notify.mjs send "Maintenance" "La synchro Google sera coupée dimanche" --link https://exemple.fr
node scripts/notify.mjs send "Nouvelle fonction" "Essayez les tendances" --link /tendances --min 1.1.0
node scripts/notify.mjs list
node scripts/notify.mjs remove <id>
```

Le script ajoute le message signé dans `public/notifications.json` du dépôt GitHub (un commit via l'API). L'app lit ce
fichier sur `raw.githubusercontent.com` (quelques minutes de cache GitHub). Sans `GITHUB_TOKEN`, c'est le fichier local
qui est modifié (à redéployer, par exemple dans l'image Docker).

Options : `--link` (adresse externe ou écran de l'app : `/`, `/tendances`, `/reglages`…), `--id` (identifiant stable),
`--min` / `--max` (ne cibler que certaines versions de l'app). Un message déjà reçu n'est jamais réaffiché.

## Annoncer une nouvelle version

Rien à envoyer : publiez une *release* GitHub (ou poussez un tag `v1.2.0`). Les apps comparent avec leur version
(`version` de `package.json`) et notifient. Si un fichier `.apk` est joint à la release, la notification le signale.
L'API GitHub sans compte est limitée à 60 requêtes par heure et par adresse IP ; l'app ne vérifie qu'une fois toutes les 3 heures.

## Format du fichier

```json
{
  "items": [
    { "id": "2027-01-05-ab12cd", "date": "2027-01-05", "title": "Titre", "body": "Texte",
      "link": "/tendances", "minVersion": "1.1.0", "sig": "<signature base64>" }
  ]
}
```

Signature : ECDSA P-256 / SHA-256 (format brut r‖s, base64) du texte
`id⏎date⏎title⏎body⏎link⏎minVersion⏎maxVersion` (champs absents = vide).
