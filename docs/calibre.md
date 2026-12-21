# Calibre

## Import your Calibre library

### Method 1: the `metadata.db` file (recommended)

1. In Calibre, click the **Calibre Library** icon, then **Switch/create library**: the library folder is shown.
   (Or right-click a book › **Open containing folder**, then go up two folders.)
2. Close Calibre (the file must not be in use).
3. In BookCraft: **Import/Export › Import files** and pick `metadata.db`.

Imported fields: title, authors, ISBN (`identifiers` table, type `isbn`), publisher, publication date, series and number,
tags (first one = genre), comments (summary), rating (out of 10, converted to 5), language. The ebook files themselves are
not copied: use “Bulk import ebooks” and select the `.epub` files from the Calibre folders.

### Method 2: CSV catalog

1. Select the books (Ctrl+A / Cmd+A for all).
2. **Convert books › Create a catalog of the books in your calibre library**.
3. Format **CSV**; in the fields tab, tick at least `title`, `authors`, `isbn` (and `series`, `series_index`, `tags`,
   `comments`, `rating`, `pubdate`, `publisher`, `languages` if you want them).
4. The file (`My Books.csv` by default) is added to the Calibre library; save it to disk and import it.

## Send your books to Calibre

1. **Import/Export › ISBN list (.txt)**.
2. In Calibre: **Add books** (button arrow) › **Add from ISBN**, paste the content of the file.
3. Calibre creates empty records; **Edit metadata › Download metadata** completes them.

The **Calibre (CSV)** export is for reference or third-party tools: Calibre does not import CSV natively.
