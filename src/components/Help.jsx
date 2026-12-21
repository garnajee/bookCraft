import { InfoButton } from './Ui'

// Help (i) shown in the app. The full documentation is in the docs/ folder of the repository.

export const HelpCsv = () => (
  <InfoButton title="CSV and Excel" doc="docs/import-export.md#csv-and-excel">
    <p>One row per book, the first row holds the column names. Names are recognised in English or French, in any order:</p>
    <table><tbody>
      <tr><th>Champ</th><th>Accepted column names</th></tr>
      <tr><td>Title *</td><td><code>title</code>, <code>titre</code></td></tr>
      <tr><td>Authors</td><td><code>authors</code>, <code>auteur</code> (separated by <code>;</code> or <code>&amp;</code>)</td></tr>
      <tr><td>ISBN *</td><td><code>isbn</code>, <code>isbn13</code>, <code>isbn10</code>, <code>ean</code></td></tr>
      <tr><td>Series / volume</td><td><code>series</code>, <code>série</code> / <code>series_index</code>, <code>tome</code></td></tr>
      <tr><td>Others</td><td><code>publisher</code>, <code>pubdate</code>, <code>pages</code>, <code>genre</code>, <code>language</code>, <code>description</code>, <code>notes</code>, <code>rating</code> (0-5), <code>read</code> (1/0), <code>shelves</code>, <code>location</code>, <code>loaned_to</code></td></tr>
    </tbody></table>
    <p>* at least the title or the ISBN. With “Complete records online”, an ISBN alone is enough: the rest is fetched automatically.</p>
    <p>Formats : <code>.csv</code> (comma or semicolon separator, UTF-8), <code>.xlsx</code>, <code>.xls</code>, <code>.ods</code> (first sheet). Goodreads and Book Catalogue exports are recognised as is.</p>
  </InfoButton>
)

export const HelpCalibre = () => (
  <InfoButton title="Import from Calibre" doc="docs/calibre.md">
    <h4>Method 1: the Calibre database (most complete)</h4>
    <ol>
      <li>In Calibre, click the “Calibre Library” icon › “Switch/create library” to see its folder, or right-click a book › “Open containing folder” and go up two levels.</li>
      <li>This folder contains <code>metadata.db</code>. Close Calibre, then import this file here.</li>
    </ol>
    <p>Imported: title, authors, ISBN, publisher, date, series and number, tags (genre), summary, rating, language.</p>
    <h4>Method 2: CSV export</h4>
    <ol>
      <li>Select the books (Ctrl+A for all).</li>
      <li>“Convert books” › “Create a catalog of the books in your calibre library”.</li>
      <li>Format <b>CSV</b>, tick the fields you want (at least title, authors, isbn), confirm.</li>
      <li>The file <code>My Books.csv</code> appears in the Calibre library: import it here.</li>
    </ol>
    <h4>To Calibre</h4>
    <p>Export an “ISBN list”, then in Calibre: “Add books” › “Add from ISBN”.</p>
  </InfoButton>
)

export const HelpSqlite = () => (
  <InfoButton title="SQLite database" doc="docs/sqlite.md">
    <p>Two kinds of <code>.db</code> / <code>.sqlite</code> files are accepted:</p>
    <h4>1. Calibre database</h4>
    <p>The <code>metadata.db</code> file from Calibre (see the Calibre help). It is recognised by its tables <code>books</code>, <code>authors</code>, <code>books_authors_link</code> and <code>identifiers</code>.</p>
    <h4>2. App format database</h4>
    <p>A table named <code>books</code>, one row per book, text columns with the same names as the CSV export:</p>
    <p><code>id, title, subtitle, authors, series, series_number, isbn, publisher, published_date, pages, format, genre, language, location, price, rating, read, read_start, read_end, signed, loaned_to, shelves, description, notes, cover, date_added</code></p>
    <p>Only <code>title</code> or <code>isbn</code> are required. Several authors or shelves: separated by <code>;</code>. <code>rating</code> from 0 to 5, <code>read</code> and <code>signed</code> are 1 or 0. A database exported by the app (“SQLite database”) has exactly this format.</p>
  </InfoButton>
)

export const HelpEbooks = () => (
  <InfoButton title="Ebooks" doc="docs/import-export.md#ebooks">
    <p>Select one or more files. For <b>EPUB</b>, the title, authors, ISBN, publisher, language, summary and cover are read from the file. For other formats (PDF, MOBI, AZW3, CBZ…), the file name is used as the title.</p>
    <p>Files stay on this device (they are not sent to the cloud) and can be exported again as a ZIP archive.</p>
  </InfoButton>
)

export const HelpIsbn = () => (
  <InfoButton title="ISBN list" doc="docs/import-export.md#isbn-list">
    <p>Paste ISBN-10 or ISBN-13, with or without dashes, one per line (or inside any text: they are detected automatically). A <code>.txt</code> file works too.</p>
    <p>Each ISBN is checked (check digit), converted to ISBN-13, then the record and cover are fetched from Google Books, completed by Open Library. ISBNs that cannot be found are listed at the end.</p>
  </InfoButton>
)

export const HelpBookCatalogue = () => (
  <InfoButton title="Book Catalogue" doc="docs/import-export.md#book-catalogue">
    <p>In the Book Catalogue app: Menu › “Administration” › “Export Books”. The file <code>export.csv</code> is created in the <code>bookCatalogue</code> folder of the phone: import it here.</p>
    <p>Authors “Last, First|…”, series “Series (#3)”, shelves, reading status, loans and notes are converted.</p>
  </InfoButton>
)

export const HelpBackup = () => (
  <InfoButton title="Full backup" doc="docs/import-export.md#json-backup">
    <p>A JSON file with all libraries, their books (including each member’s reading and ratings) and shelves. To restore: “Import files” and pick this file. The most recent records are kept, nothing is duplicated.</p>
    <p>Attached ebooks and cloud credentials are not included.</p>
  </InfoButton>
)
