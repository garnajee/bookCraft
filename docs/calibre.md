# Calibre

## Importer sa bibliothèque Calibre

### Méthode 1 : le fichier `metadata.db` (recommandée)

1. Dans Calibre, cliquez sur l'icône **Bibliothèque Calibre** puis **Changer / créer une bibliothèque** : le dossier de la bibliothèque
   s'affiche. (Ou clic droit sur un livre › **Ouvrir le dossier contenant**, puis remontez de deux dossiers.)
2. Fermez Calibre (le fichier ne doit pas être en cours d'écriture).
3. Dans Bibliothèque : **Import/Export › Importer des fichiers** et choisissez `metadata.db`.

Champs repris : titre, auteurs, ISBN (table `identifiers`, type `isbn`), éditeur, date de publication, série et numéro,
étiquettes (premier = genre), commentaires (résumé), note (sur 10, convertie sur 5), langue. Les fichiers ebooks eux-mêmes
ne sont pas copiés : utilisez « Importer des ebooks en masse » en sélectionnant les fichiers `.epub` des dossiers Calibre.

### Méthode 2 : catalogue CSV

1. Sélectionnez les livres (Ctrl+A / Cmd+A pour tous).
2. **Convertir des livres › Créer un catalogue des livres sélectionnés**.
3. Format **CSV** ; dans l'onglet des champs, cochez au moins `title`, `authors`, `isbn` (et `series`, `series_index`, `tags`,
   `comments`, `rating`, `pubdate`, `publisher`, `languages` si vous les voulez).
4. Le fichier (par défaut `My Books.csv`) est ajouté à la bibliothèque Calibre ; enregistrez-le sur le disque et importez-le.

## Envoyer ses livres vers Calibre

1. **Import/Export › Liste d'ISBN (.txt)**.
2. Dans Calibre : **Ajouter des livres** (flèche du bouton) › **Ajouter à partir des ISBN**, collez le contenu du fichier.
3. Calibre crée des fiches vides ; **Modifier les métadonnées › Télécharger les métadonnées** les complète.

L'export **Calibre (CSV)** sert de référence ou pour des outils tiers : Calibre n'importe pas les CSV nativement.
