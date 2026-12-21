# Métadonnées et couvertures

## Sources

Google Books en priorité, Open Library en complément (Réglages › Informations des livres pour inverser).
Pour un ISBN, les deux sources sont interrogées en parallèle ; chaque champ vient de la première source qui le fournit.

Google Books est appelé avec la clé API (`VITE_GOOGLE_BOOKS_KEY`) : les essais sans clé sont systématiquement refusés
par Google (erreur 429, quota anonyme à zéro), cette méthode a donc été abandonnée.

Vérifications appliquées à chaque fiche : espaces et valeurs vides (« undefined », « N/A »…) retirés, nombre de pages plausible,
date contenant une année, ISBN validé par sa clé de contrôle et converti en ISBN-13, résumé trop court ignoré, doublons d'auteurs retirés.

Sur un livre : **Modifier › Choisir la source des informations** compare Google Books et Open Library champ par champ ; touchez la
valeur à garder ou « Tout depuis … ». Seules les couvertures qui s'affichent réellement sont proposées.

## Couvertures

Toujours une couverture : image vérifiée, sinon couverture générée (dégradé + titre + auteur).

Ordre d'essai : couverture enregistrée, autres images des sources, Open Library par ISBN. Une image est refusée si elle répond
404 ou si elle est minuscule (image « pas de couverture »). Une erreur réseau passagère est réessayée (3 fois). Les images
ne se chargent qu'à l'approche de l'écran.

## Cache

Chaque couverture est réduite à 300 px de large et recompressée en **AVIF** si le navigateur sait l'encoder, sinon **WebP**,
sinon JPEG (quelques Ko par image). Le cache a une taille maximale (Réglages › Couvertures, 40 Mo par défaut) : au-delà,
les images vues le moins récemment sont effacées. Les images introuvables sont mémorisées 7 jours pour éviter de les redemander.

Les images Google Books ne sont pas lisibles directement par un navigateur (CORS) : l'app Android les télécharge en natif, le
serveur Docker les relaie (`/img-proxy/`, hôtes Google fixes uniquement). Sur un site statique sans relais, elles sont
vérifiées et affichées directement, sans recompression.

Les photos de couverture prises avec l'appareil sont aussi recompressées (AVIF/WebP) avant d'être enregistrées et synchronisées.
