# Import and export

**Import/Export** screen. Imports go into the library currently shown. Two options apply to every import:

- **Skip duplicates**: a book whose ISBN (or id) already exists is not imported again.
- **Complete records online**: for each row with an ISBN, missing fields and the cover are fetched
  (Google Books first, Open Library as a complement; the order can be changed).

## CSV and Excel

Accepted: `.csv` / `.tsv` (UTF-8, comma, semicolon or tab separator), `.xlsx`, `.xls`, `.ods`, `.numbers` (first sheet).
The first row holds the column names; order does not matter and case is ignored. English and French names are recognised.

| Field | Recognised columns | Format |
|---|---|---|
| Id | `book_uuid`, `uuid`, `id` | optional; a known id updates instead of duplicating |
| Title | `title`, `titre`, `book title`, `nom` | **title or ISBN required** |
| Subtitle | `subtitle`, `sous-titre` | |
| Authors | `author_details`, `authors`, `author`, `auteurs`, `auteur`, `author l-f` | several: separated by `;`, `&` or `\|` (Book Catalogue format “Last, First\|…”) |
| ISBN | `isbn13`, `isbn`, `isbn10`, `ean`, `identifiers` (`isbn:978…`) | ISBN-10 or ISBN-13, dashes allowed, converted to ISBN-13 |
| Publisher | `publisher`, `éditeur`, `editeur` | |
| Date | `date_published`, `pubdate`, `published_date`, `year published`, `date`… | YYYY or YYYY-MM-DD |
| Pages | `pages`, `number of pages`, `nombre de pages` | number |
| Series | `series_details`, `series`, `série`, `collection` | `Name (#3)` recognised |
| Volume | `series_index`, `series_number`, `tome`, `volume` | |
| Genre | `genre`, `tags`, `categories`, `catégorie` | first item kept |
| Language | `language`, `languages`, `langue` | `en`, `fr`, `fre`… |
| Summary | `description`, `comments`, `résumé` | HTML removed |
| Notes | `notes`, `private notes`, `my review` | |
| Rating | `rating`, `my rating`, `note` | 0 to 5 (out of 10: divided by 2) |
| Read | `read`, `lu`, `exclusive shelf` | `1`, `yes`, `true`, `read` |
| Reading dates | `read_start`, `read_end`, `date read` | |
| Shelves | `bookshelf`, `bookshelves`, `shelves`, `étagères` | separated by `;`, `\|` or `,` |
| Location, format, price | `location`, `format`, `price` / `list_price` | |
| Signed | `signed` | `1` / `0` |
| Lent to | `loaned_to`, `loaned to` | |
| Cover | `cover`, `cover_url`, `thumbnail` | http(s) address; checked when displayed |

Imported **read / rating / reading dates** become **your** personal data (see [sync-and-sharing.md](Sync-and-sharing)).

Minimal example:

```csv
isbn
9782070612758
978-2-07-036002-4
```

## Book Catalogue

In the Book Catalogue app: menu **Administration › Export Books**. The `export.csv` file is created in the
`bookCatalogue` folder of the phone storage. Import it as is. The “Book Catalogue format” export produces a file with the
same columns (column names reconstructed from public exports: check them against your version).

## Goodreads

“My Books › Import and export › Export Library”: the CSV is recognised (columns `Title`, `Author`, `ISBN13`,
`My Rating`, `Exclusive Shelf`, `Bookshelves`, `Date Read`).

## ISBN list

Paste ISBN-10 or ISBN-13 (one per line, or inside any text), or import a `.txt` file. Each ISBN is validated with its
check digit, converted to ISBN-13, then looked up (4 requests in parallel). ISBNs that cannot be found are listed at the end.

## Ebooks

EPUB: title, authors, ISBN, publisher, date, language, summary, subject and cover are read from the file
(`META-INF/container.xml`, then the OPF file). PDF, MOBI, AZW/AZW3, FB2, CBZ/CBR: the file name is used as the title.
Files stay on the device (IndexedDB) and are not synced; the “Attached ebooks” export produces a ZIP archive.

## JSON backup

```json
{ "app": "bibliotheque", "version": 1, "savedAt": 1765900000000,
  "libraries": [ { "id": "…", "name": "My library", "shelves": [], "members": {} } ],
  "books": [ { "id": "…", "libraryId": "…", "title": "…", "userData": { "<profileId>": { "read": true, "rating": 4 } } } ] }
```

Restoring merges: for each library and each book, the most recent version (`updatedAt`) is kept.
A JSON file holding just an array of books (or `{ "books": [...] }`) is also accepted.

## Exports

| Export | Content |
|---|---|
| CSV, Excel, ODS | all the columns above (English names), your read/rating |
| Book Catalogue format | Book Catalogue export columns |
| Calibre (CSV) | `title, authors (A & B), isbn, publisher, pubdate, series, series_index, tags, comments, rating (out of 10), languages, identifiers` |
| ISBN list | one ISBN-13 per line (for Calibre “Add from ISBN”) |
| SQLite | see [sqlite.md](SQLite-format) |
| JSON | the library’s books |
| Attached ebooks | ZIP of the files |
| Full backup | every library (see above) |

In the Android app, every export opens the system "save as" window: you choose the folder and the file name, and a message confirms the result. Nothing is written without your choice, and no storage permission is needed.
