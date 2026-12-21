# Importer et exporter

Écran **Import/Export**. L'import se fait dans la bibliothèque affichée. Deux options s'appliquent à tous les imports :

- **Ignorer les doublons** : un livre dont l'ISBN (ou l'identifiant) existe déjà n'est pas réimporté.
- **Compléter les fiches en ligne** : pour chaque ligne qui a un ISBN, les champs manquants et la couverture sont récupérés
  (Google Books d'abord, Open Library en complément ; ordre réglable).

## CSV et Excel

Formats acceptés : `.csv` / `.tsv` (UTF-8, séparateur virgule, point-virgule ou tabulation), `.xlsx`, `.xls`, `.ods`, `.numbers`
(première feuille). La première ligne contient les noms de colonnes ; l'ordre n'a pas d'importance et la casse est ignorée.

| Champ | Colonnes reconnues | Format |
|---|---|---|
| Identifiant | `book_uuid`, `uuid`, `id` | facultatif ; un identifiant connu met à jour au lieu de dupliquer |
| Titre | `title`, `titre`, `book title`, `nom` | **titre ou ISBN obligatoire** |
| Sous-titre | `subtitle`, `sous-titre` | |
| Auteurs | `author_details`, `authors`, `author`, `auteurs`, `auteur`, `author l-f` | plusieurs : séparés par `;`, `&` ou `\|` (format Book Catalogue « Nom, Prénom\|… ») |
| ISBN | `isbn13`, `isbn`, `isbn10`, `ean`, `identifiers` (`isbn:978…`) | ISBN-10 ou ISBN-13, tirets acceptés, converti en ISBN-13 |
| Éditeur | `publisher`, `éditeur`, `editeur` | |
| Date | `date_published`, `pubdate`, `published_date`, `année`, `date`… | AAAA ou AAAA-MM-JJ |
| Pages | `pages`, `number of pages`, `nombre de pages` | nombre |
| Série | `series_details`, `series`, `série`, `collection` | `Nom (#3)` reconnu |
| Tome | `series_index`, `series_number`, `tome`, `volume` | |
| Genre | `genre`, `tags`, `categories`, `catégorie` | premier élément gardé |
| Langue | `language`, `languages`, `langue` | `fr`, `fre`, `en`… |
| Résumé | `description`, `comments`, `résumé` | HTML retiré |
| Notes | `notes`, `private notes`, `my review` | |
| Note | `rating`, `my rating`, `note` | 0 à 5 (sur 10 : divisé par 2) |
| Lu | `read`, `lu`, `exclusive shelf` | `1`, `oui`, `true`, `read` |
| Lecture | `read_start`, `read_end`, `date read` | |
| Étagères | `bookshelf`, `bookshelves`, `shelves`, `étagères` | séparées par `;`, `\|` ou `,` |
| Emplacement, format, prix | `location`, `format`, `price` / `list_price` | |
| Dédicacé | `signed` | `1` / `0` |
| Prêté à | `loaned_to`, `prêté à` | |
| Couverture | `cover`, `cover_url`, `thumbnail` | adresse http(s) ; vérifiée à l'affichage |

Les colonnes **lu / note / dates de lecture** importées deviennent **vos** données personnelles (voir
[synchronisation-partage.md](Synchronisation-et-partage)).

Exemple minimal :

```csv
isbn
9782070612758
978-2-07-036002-4
```

## Book Catalogue

Dans l'application Book Catalogue : menu **Administration › Exporter des livres** (« Export Books »). Le fichier `export.csv`
est créé dans le dossier `bookCatalogue` du stockage du téléphone. Importez-le tel quel. L'export « Format Book Catalogue »
produit un fichier aux mêmes colonnes (noms de colonnes reconstitués d'après les exports publics : à vérifier sur votre version).

## Goodreads

« My Books › Import and export › Export Library » : le CSV obtenu est reconnu (colonnes `Title`, `Author`, `ISBN13`,
`My Rating`, `Exclusive Shelf`, `Bookshelves`, `Date Read`).

## Liste d'ISBN

Collez des ISBN-10 ou ISBN-13 (un par ligne, ou dans n'importe quel texte), ou importez un fichier `.txt`. Chaque ISBN est validé
par sa clé de contrôle, converti en ISBN-13, puis recherché (4 requêtes en parallèle). Les ISBN introuvables sont affichés à la fin.

## Ebooks

EPUB : titre, auteurs, ISBN, éditeur, date, langue, résumé, sujet et couverture sont lus dans le fichier (`META-INF/container.xml`
puis le fichier OPF). PDF, MOBI, AZW/AZW3, FB2, CBZ/CBR : le nom du fichier sert de titre. Les fichiers restent sur l'appareil
(IndexedDB) et ne sont pas synchronisés ; l'export « Ebooks joints » produit une archive ZIP.

## Sauvegarde JSON

```json
{ "app": "bibliotheque", "version": 1, "savedAt": 1765900000000,
  "libraries": [ { "id": "…", "name": "Ma bibliothèque", "shelves": [], "members": {} } ],
  "books": [ { "id": "…", "libraryId": "…", "title": "…", "userData": { "<idProfil>": { "read": true, "rating": 4 } } } ] }
```

La restauration fusionne : pour chaque bibliothèque et chaque livre, la version la plus récente (`updatedAt`) est gardée.
Un JSON contenant simplement un tableau de livres (ou `{ "books": [...] }`) est aussi accepté.

## Exports

| Export | Contenu |
|---|---|
| CSV, Excel, ODS | toutes les colonnes ci-dessus (noms anglais), vos lu/note |
| Format Book Catalogue | colonnes de l'export Book Catalogue |
| Calibre (CSV) | `title, authors (A & B), isbn, publisher, pubdate, series, series_index, tags, comments, rating (sur 10), languages, identifiers` |
| Liste d'ISBN | un ISBN-13 par ligne (pour Calibre « Ajouter à partir des ISBN ») |
| SQLite | voir [sqlite.md](Format-SQLite) |
| JSON | les livres de la bibliothèque |
| Ebooks joints | ZIP des fichiers |
| Sauvegarde complète | toutes les bibliothèques (voir plus haut) |
