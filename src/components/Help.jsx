import { InfoButton } from './Ui'

// Aides (i) affichées dans l'app. La documentation complète est dans le dossier docs/ du dépôt.

export const HelpCsv = () => (
  <InfoButton title="CSV et Excel" doc="docs/import-export.md#csv-et-excel">
    <p>Une ligne par livre, la première ligne contient les noms de colonnes. Les noms sont reconnus en français ou en anglais, dans n’importe quel ordre :</p>
    <table><tbody>
      <tr><th>Champ</th><th>Noms de colonne acceptés</th></tr>
      <tr><td>Titre *</td><td><code>title</code>, <code>titre</code></td></tr>
      <tr><td>Auteurs</td><td><code>authors</code>, <code>auteur</code> (séparés par <code>;</code> ou <code>&amp;</code>)</td></tr>
      <tr><td>ISBN *</td><td><code>isbn</code>, <code>isbn13</code>, <code>isbn10</code>, <code>ean</code></td></tr>
      <tr><td>Série / tome</td><td><code>series</code>, <code>série</code> / <code>series_index</code>, <code>tome</code></td></tr>
      <tr><td>Autres</td><td><code>publisher</code>, <code>pubdate</code>, <code>pages</code>, <code>genre</code>, <code>language</code>, <code>description</code>, <code>notes</code>, <code>rating</code> (0-5), <code>read</code> (1/0), <code>shelves</code>, <code>location</code>, <code>loaned_to</code></td></tr>
    </tbody></table>
    <p>* au moins le titre ou l’ISBN. Avec « Compléter les fiches en ligne », un ISBN seul suffit : le reste est récupéré automatiquement.</p>
    <p>Formats : <code>.csv</code> (séparateur virgule ou point-virgule, UTF-8), <code>.xlsx</code>, <code>.xls</code>, <code>.ods</code> (première feuille). Les exports Goodreads et Book Catalogue sont reconnus tels quels.</p>
  </InfoButton>
)

export const HelpCalibre = () => (
  <InfoButton title="Importer depuis Calibre" doc="docs/calibre.md">
    <h4>Méthode 1 : la base Calibre (la plus complète)</h4>
    <ol>
      <li>Dans Calibre, cliquez sur l’icône « Bibliothèque Calibre » › « Changer / créer une bibliothèque » pour voir son dossier, ou faites un clic droit sur un livre › « Ouvrir le dossier contenant » et remontez de deux niveaux.</li>
      <li>Dans ce dossier se trouve <code>metadata.db</code>. Fermez Calibre, puis importez ce fichier ici.</li>
    </ol>
    <p>Sont repris : titre, auteurs, ISBN, éditeur, date, série et numéro, étiquettes (genre), résumé, note, langue.</p>
    <h4>Méthode 2 : export CSV</h4>
    <ol>
      <li>Sélectionnez les livres (Ctrl+A pour tous).</li>
      <li>« Convertir des livres » › « Créer un catalogue des livres sélectionnés ».</li>
      <li>Format <b>CSV</b>, cochez les champs voulus (au moins title, authors, isbn), validez.</li>
      <li>Le fichier <code>My Books.csv</code> apparaît dans la bibliothèque Calibre : importez-le ici.</li>
    </ol>
    <h4>Vers Calibre</h4>
    <p>Exportez une « Liste d’ISBN », puis dans Calibre : « Ajouter des livres » › « Ajouter à partir des ISBN ».</p>
  </InfoButton>
)

export const HelpSqlite = () => (
  <InfoButton title="Base de données SQLite" doc="docs/sqlite.md">
    <p>Deux types de fichiers <code>.db</code> / <code>.sqlite</code> sont acceptés :</p>
    <h4>1. Base Calibre</h4>
    <p>Le fichier <code>metadata.db</code> de Calibre (voir l’aide Calibre). Il est reconnu grâce à ses tables <code>books</code>, <code>authors</code>, <code>books_authors_link</code> et <code>identifiers</code>.</p>
    <h4>2. Base au format de l’app</h4>
    <p>Une table nommée <code>books</code>, une ligne par livre, colonnes de type texte portant les mêmes noms que l’export CSV :</p>
    <p><code>id, title, subtitle, authors, series, series_number, isbn, publisher, published_date, pages, format, genre, language, location, price, rating, read, read_start, read_end, signed, loaned_to, shelves, description, notes, cover, date_added</code></p>
    <p>Seules <code>title</code> ou <code>isbn</code> sont obligatoires. Plusieurs auteurs ou étagères : séparés par <code>;</code>. <code>rating</code> de 0 à 5, <code>read</code> et <code>signed</code> valent 1 ou 0. Une base exportée par l’app (« Base de données SQLite ») a exactement ce format.</p>
  </InfoButton>
)

export const HelpEbooks = () => (
  <InfoButton title="Ebooks" doc="docs/import-export.md#ebooks">
    <p>Sélectionnez un ou plusieurs fichiers. Pour les <b>EPUB</b>, le titre, les auteurs, l’ISBN, l’éditeur, la langue, le résumé et la couverture sont lus dans le fichier. Pour les autres formats (PDF, MOBI, AZW3, CBZ…), le nom du fichier sert de titre.</p>
    <p>Les fichiers restent sur cet appareil (ils ne sont pas envoyés dans le cloud) et peuvent être réexportés en archive ZIP.</p>
  </InfoButton>
)

export const HelpIsbn = () => (
  <InfoButton title="Liste d’ISBN" doc="docs/import-export.md#liste-disbn">
    <p>Collez des ISBN-10 ou ISBN-13, avec ou sans tirets, un par ligne (ou dans n’importe quel texte : ils sont détectés automatiquement). Un fichier <code>.txt</code> fonctionne aussi.</p>
    <p>Chaque ISBN est vérifié (clé de contrôle), converti en ISBN-13, puis la fiche et la couverture sont récupérées sur Google Books, complétées par Open Library. Les ISBN introuvables sont listés à la fin.</p>
  </InfoButton>
)

export const HelpBookCatalogue = () => (
  <InfoButton title="Book Catalogue" doc="docs/import-export.md#book-catalogue">
    <p>Dans l’application Book Catalogue : Menu › « Administration » › « Exporter des livres ». Le fichier <code>export.csv</code> est créé dans le dossier <code>bookCatalogue</code> du téléphone : importez-le ici.</p>
    <p>Les auteurs « Nom, Prénom|… », les séries « Série (#3) », les étagères, la lecture, les prêts et les notes sont convertis.</p>
  </InfoButton>
)

export const HelpBackup = () => (
  <InfoButton title="Sauvegarde complète" doc="docs/import-export.md#sauvegarde-json">
    <p>Un fichier JSON avec toutes les bibliothèques, leurs livres (y compris les lectures et notes de chaque membre) et les étagères. Pour restaurer : « Importer des fichiers » et choisissez ce fichier. Les fiches les plus récentes sont conservées, rien n’est dupliqué.</p>
    <p>Les ebooks joints et les identifiants cloud ne sont pas inclus.</p>
  </InfoButton>
)
