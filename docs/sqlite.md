# SQLite database format

Import accepts a `.db`, `.sqlite` or `.sqlite3` file of two kinds.

## 1. Calibre database

Recognised by the `books_authors_link` and `identifiers` tables. See [calibre.md](calibre.md).

## 2. BookCraft format database

A **`books`** table, one row per book. Every column can be `TEXT`; unknown columns are ignored, missing ones stay empty.
Column names are those of the CSV import (see [import-export.md](import-export.md)); the app’s SQLite export produces
exactly this schema:

```sql
CREATE TABLE books (
  "id" TEXT,            -- id (optional, avoids duplicates when re-importing)
  "title" TEXT,         -- title (title or isbn required)
  "subtitle" TEXT,
  "authors" TEXT,       -- "Author 1; Author 2"
  "series" TEXT,
  "series_number" TEXT,
  "isbn" TEXT,          -- ISBN-10 or ISBN-13
  "publisher" TEXT,
  "published_date" TEXT,-- YYYY or YYYY-MM-DD
  "pages" TEXT,
  "format" TEXT,
  "genre" TEXT,
  "language" TEXT,
  "location" TEXT,
  "price" TEXT,
  "rating" TEXT,        -- 0 to 5
  "read" TEXT,          -- 1 or 0
  "read_start" TEXT,
  "read_end" TEXT,
  "signed" TEXT,        -- 1 or 0
  "loaned_to" TEXT,
  "shelves" TEXT,       -- "Shelf 1; Shelf 2"
  "description" TEXT,
  "notes" TEXT,
  "cover" TEXT,         -- http(s) address of the image
  "date_added" TEXT     -- YYYY-MM-DD
);
```

Creating a database by hand:

```sh
sqlite3 my-books.db "CREATE TABLE books (title TEXT, authors TEXT, isbn TEXT, read TEXT);
INSERT INTO books VALUES ('The Little Prince', 'Antoine de Saint-Exupéry', '9782070612758', '1');"
```

The file is read in the browser (sql.js, WebAssembly): it is never sent anywhere.
