# Format de base SQLite

L'import accepte un fichier `.db`, `.sqlite` ou `.sqlite3` de deux types.

## 1. Base Calibre

Reconnue par la présence des tables `books_authors_link` et `identifiers`. Voir [calibre.md](calibre.md).

## 2. Base au format Bibliothèque

Une table **`books`**, une ligne par livre. Toutes les colonnes peuvent être de type `TEXT` ; les colonnes inconnues sont ignorées,
les colonnes absentes restent vides. Les noms de colonnes sont ceux de l'import CSV (voir [import-export.md](import-export.md)) ;
l'export SQLite de l'app produit exactement ce schéma :

```sql
CREATE TABLE books (
  "id" TEXT,            -- identifiant (facultatif, évite les doublons à la réimportation)
  "title" TEXT,         -- titre (titre ou isbn obligatoire)
  "subtitle" TEXT,
  "authors" TEXT,       -- "Auteur 1; Auteur 2"
  "series" TEXT,
  "series_number" TEXT,
  "isbn" TEXT,          -- ISBN-10 ou ISBN-13
  "publisher" TEXT,
  "published_date" TEXT,-- AAAA ou AAAA-MM-JJ
  "pages" TEXT,
  "format" TEXT,
  "genre" TEXT,
  "language" TEXT,
  "location" TEXT,
  "price" TEXT,
  "rating" TEXT,        -- 0 à 5
  "read" TEXT,          -- 1 ou 0
  "read_start" TEXT,
  "read_end" TEXT,
  "signed" TEXT,        -- 1 ou 0
  "loaned_to" TEXT,
  "shelves" TEXT,       -- "Étagère 1; Étagère 2"
  "description" TEXT,
  "notes" TEXT,
  "cover" TEXT,         -- adresse http(s) de l'image
  "date_added" TEXT     -- AAAA-MM-JJ
);
```

Exemple pour créer une base à la main :

```sh
sqlite3 mes-livres.db "CREATE TABLE books (title TEXT, authors TEXT, isbn TEXT, read TEXT);
INSERT INTO books VALUES ('Le Petit Prince', 'Antoine de Saint-Exupéry', '9782070612758', '1');"
```

La lecture se fait dans le navigateur (sql.js, WebAssembly) : le fichier n'est envoyé nulle part.
