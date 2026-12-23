import { useState } from 'react'
import { Page, Card, Row, Label, Switch, Sheet, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import { useCurrentLibrary, db, addBooks, liveBooks, now, myData } from '../db'
import { HelpCsv, HelpCalibre, HelpSqlite, HelpEbooks, HelpIsbn, HelpBookCatalogue, HelpBackup } from '../components/Help'
import { notify } from '../notifications'
import { lookupIsbn } from '../api/books'
import { extractIsbns } from '../isbn'
import { tx, txn } from '../i18n'
import { cfg } from '../config'
import {
  readCsv, readSheet, readJson, readSqlite, readEbook, booksToRows, booksToBookCatalogue, booksToCalibre,
  toCsv, toSheet, toSqlite, ebooksZip, download,
} from '../io/formats'

const stamp = () => new Date().toISOString().slice(0, 10)
const safe = (s) => s.replace(/[^\wÀ-ſ -]+/g, '').trim().replace(/\s+/g, '_') || 'bibliotheque'

export default function ImportExport() {
  const toast = useToast()
  const { lib, libs } = useCurrentLibrary()
  const [pending, setPending] = useState(null) // { books, files, label }
  const [skipDup, setSkipDup] = useState(true)
  const [complete, setComplete] = useState(true)
  const [progress, setProgress] = useState(null)
  const [isbnText, setIsbnText] = useState('')
  const [isbnOpen, setIsbnOpen] = useState(false)
  const [allLibs, setAllLibs] = useState(false)

  if (!lib) return null
  const ro = lib.readOnly

  const readFiles = async (fileList) => {
    const files = [...fileList]
    if (!files.length) return
    try {
      let books = []
      const ebookFiles = new Map()
      for (const f of files) {
        const ext = f.name.split('.').pop().toLowerCase()
        if (ext === 'csv' || ext === 'tsv') books.push(...(await readCsv(f)))
        else if (['xlsx', 'xls', 'ods', 'numbers'].includes(ext)) books.push(...(await readSheet(f)))
        else if (ext === 'json') {
          const r = await readJson(f)
          if (r.backup) return restoreBackup(r.backup)
          books.push(...r.books)
        } else if (['db', 'sqlite', 'sqlite3'].includes(ext)) books.push(...(await readSqlite(f)))
        else if (ext === 'txt') {
          setIsbnText(await f.text())
          setIsbnOpen(true)
          return
        } else if (['epub', 'pdf', 'mobi', 'azw', 'azw3', 'fb2', 'cbz', 'cbr'].includes(ext)) {
          const b = await readEbook(f)
          b.id = crypto.randomUUID()
          ebookFiles.set(b.id, f)
          books.push(b)
        } else toast(tx("Unsupported format: {0}", [f.name]))
      }
      if (!books.length) return toast(tx("No book found in this file"))
      setPending({ books, files: ebookFiles, label: files.length === 1 ? files[0].name : `${files.length} files` })
    } catch (e) { toast(e.message) }
  }

  const runImport = async () => {
    const { books, files } = pending
    setPending(null)
    const existing = await liveBooks(lib.id)
    const isbns = new Set(existing.map((b) => b.isbn).filter(Boolean))
    const ids = new Set(existing.map((b) => b.id))
    // Books without an ISBN are matched on title + authors.
    const key = (b) => [b.title, ...(b.authors || []).slice().sort()].map((x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).join('|')
    const titles = new Set(existing.filter((b) => !b.isbn).map(key))
    let list = skipDup ? books.filter((b) => !(b.isbn ? isbns.has(b.isbn) : titles.has(key(b))) && !ids.has(b.id)) : books.map((b) => (ids.has(b.id) ? { ...b, id: undefined } : b))
    const skipped = books.length - list.length
    if (complete) {
      const todo = list.filter((b) => b.isbn && (!b.title || !b.cover || !b.authors?.length))
      setProgress({ done: 0, total: todo.length, label: tx("Completing records") })
      let done = 0
      await pool(todo, 4, async (b) => {
        try {
          const r = await lookupIsbn(b.isbn)
          if (r) for (const [k, v] of Object.entries(r)) if (v && (!b[k] || (Array.isArray(b[k]) && !b[k].length))) b[k] = v
        } catch { /* keep the row as is */ }
        setProgress((p) => ({ ...p, done: ++done }))
      })
    }
    list = list.filter((b) => b.title)
    const saved = await addBooks(lib.id, list)
    for (const b of saved) {
      const f = files.get(b.id)
      if (f) await db.files.put({ bookId: b.id, name: f.name, blob: f, size: f.size })
    }
    setProgress(null)
    toast(txn(saved.length, '{0} book imported|{0} books imported') + (skipped ? txn(skipped, ', {0} duplicate skipped|, {0} duplicates skipped') : ''))
    notify({ title: tx("Import finished: {0} book(s)", [saved.length]), body: tx("In “{0}”{1}", [lib.name, skipped ? ` · ${skipped} duplicate(s) skipped` : '']), kind: 'info', link: '/' })
  }

  const runIsbnList = async () => {
    const isbns = extractIsbns(isbnText)
    if (!isbns.length) return toast(tx("No valid ISBN found"))
    setIsbnOpen(false)
    const existing = new Set((await liveBooks(lib.id)).map((b) => b.isbn))
    const todo = skipDup ? isbns.filter((i) => !existing.has(i)) : isbns
    const found = []
    const missing = []
    let done = 0
    setProgress({ done: 0, total: todo.length, label: tx("Looking up ISBNs") })
    await pool(todo, 4, async (isbn) => {
      try {
        const r = await lookupIsbn(isbn)
        r ? found.push(r) : missing.push(isbn)
      } catch { missing.push(isbn) }
      setProgress((p) => ({ ...p, done: ++done }))
    })
    await addBooks(lib.id, found)
    setProgress(null)
    setIsbnText(missing.length ? tx("ISBNs not found:\n{0}", [missing.join('\n')]) : '')
    toast(`${txn(found.length, '{0} book added|{0} books added')}${missing.length ? tx(", {0} not found", [missing.length]) : ''}${isbns.length - todo.length ? tx(", {0} already present", [isbns.length - todo.length]) : ''}`)
    if (missing.length) setIsbnOpen(true)
  }

  const restoreBackup = async (backup) => {
    if (!confirm(tx("Restore {0} library(ies) and {1} book(s)? The most recent records are kept.", [backup.libraries.length, backup.books.length]))) return
    await db.transaction('rw', db.libraries, db.books, async () => {
      for (const l of backup.libraries) {
        const cur = await db.libraries.get(l.id)
        if (!cur || (l.updatedAt || 0) > (cur.updatedAt || 0)) await db.libraries.put({ ...l, sync: cur?.sync || l.sync || null })
      }
      for (const b of backup.books) {
        const cur = await db.books.get(b.id)
        if (!cur || (b.updatedAt || 0) > (cur.updatedAt || 0)) await db.books.put(b)
      }
    })
    toast(tx("Backup restored"))
  }

  // Exported read / rating / date columns are those of the current user.
  const exportBooks = async () => {
    const list = allLibs ? (await db.books.toArray()).filter((b) => !b.deleted) : await liveBooks(lib.id)
    return list.map((b) => ({ ...b, ...myData(b) }))
  }
  const base = allLibs ? `libraries_${stamp()}` : `${safe(lib.name)}_${stamp()}`
  const exp = async (kind) => {
    const books = await exportBooks()
    if (!books.length && kind !== 'backup') return toast(tx("No book to export"))
    if (kind === 'csv') download(`${base}.csv`, toCsv(booksToRows(books)), 'text/csv;charset=utf-8')
    if (kind === 'xlsx') download(`${base}.xlsx`, await toSheet(booksToRows(books), 'xlsx'))
    if (kind === 'ods') download(`${base}.ods`, await toSheet(booksToRows(books), 'ods'))
    if (kind === 'bc') download(`${base}_book-catalogue.csv`, toCsv(booksToBookCatalogue(books)), 'text/csv;charset=utf-8')
    if (kind === 'calibre') download(`${base}_calibre.csv`, toCsv(booksToCalibre(books)), 'text/csv;charset=utf-8')
    if (kind === 'isbn') download(`${base}_isbn.txt`, books.map((b) => b.isbn).filter(Boolean).join('\n'), 'text/plain')
    if (kind === 'sqlite') download(`${base}.db`, await toSqlite(books))
    if (kind === 'json') download(`${base}.json`, JSON.stringify({ app: 'bibliotheque', version: 1, books }, null, 1), 'application/json')
    if (kind === 'backup') {
      const data = { app: 'bibliotheque', version: 1, savedAt: now(), libraries: (await db.libraries.toArray()).map(({ sync, ...l }) => l), books: await db.books.toArray() }
      download(`sauvegarde_bibliotheque_${stamp()}.json`, JSON.stringify(data), 'application/json')
    }
    if (kind === 'ebooks') {
      const withFiles = books.filter((b) => b.hasEbook)
      if (!withFiles.length) return toast(tx("No ebook attached in this library"))
      setProgress({ done: 0, total: 1, label: tx("Preparing the archive") })
      download(`${base}_ebooks.zip`, await ebooksZip(withFiles, (id) => db.files.get(id)))
      setProgress(null)
    }
  }

  return (
    <Page title={tx("Import / Export")} sub={tx('Library: {0}', [lib.name])}>
      <div className="btn-row" style={{ marginBottom: 12 }}>
        <a className="btn text" href={`https://github.com/${cfg('githubRepo')}/wiki/Import-and-export`} target="_blank" rel="noopener noreferrer"><Icon name="info" size={18} /> {tx("Import/export wiki")}</a>
      </div>
      {progress && (
        <Card pad>
          <div style={{ marginBottom: 10 }}>{progress.label} · {progress.done}/{progress.total}</div>
          <div className="progress"><div style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} /></div>
        </Card>
      )}

      <Label>{tx("Import")}</Label>
      <Card>
        <label className={`row with-icon${ro ? ' disabled' : ''}`} style={{ cursor: 'pointer' }}>
          <div className="squircle" style={{ background: '#24a148' }}><Icon name="upload" /></div>
          <div className="row-body">
            <div className="row-title">{tx("Import files")}</div>
            <div className="row-sub">{tx("CSV, Excel (xlsx, xls, ods), Book Catalogue, Goodreads, Calibre (CSV or metadata.db), SQLite database, JSON backup")}</div>
          </div>
          <input type="file" hidden multiple accept=".csv,.tsv,.xlsx,.xls,.ods,.numbers,.json,.db,.sqlite,.sqlite3,.txt" onChange={(e) => { readFiles(e.target.files); e.target.value = '' }} />
          <HelpCsv />
        </label>
        <label className={`row with-icon${ro ? ' disabled' : ''}`} style={{ cursor: 'pointer' }}>
          <div className="squircle" style={{ background: '#2d9cdb' }}><Icon name="book" /></div>
          <div className="row-body">
            <div className="row-title">{tx("Bulk import ebooks")}</div>
            <div className="row-sub">{tx("EPUB (title, author, ISBN and cover read automatically), PDF, MOBI, AZW3, CBZ…")}</div>
          </div>
          <input type="file" hidden multiple accept=".epub,.pdf,.mobi,.azw,.azw3,.fb2,.cbz,.cbr" onChange={(e) => { readFiles(e.target.files); e.target.value = '' }} />
          <HelpEbooks />
        </label>
        <Row icon="scan" color="#f2994a" title={tx("ISBN list")} sub={tx("Paste ISBN-10 or ISBN-13 (one per line, or a .txt file): records and covers are fetched")} end={<HelpIsbn />} onClick={() => setIsbnOpen(true)} disabled={ro} />
      </Card>
      <Card>
        <Row icon="book" color="#c0841a" title={tx("From Calibre")} sub={tx("How to export your Calibre library")} end={<HelpCalibre />} />
        <Row icon="key" color="#4f4f4f" title={tx("SQLite database")} sub={tx("Expected database format")} end={<HelpSqlite />} />
        <Row icon="library" color="#9b51e0" title={tx("From Book Catalogue")} sub={tx("Export from the original app")} end={<HelpBookCatalogue />} />
      </Card>
      <Card>
        <Row title={tx("Skip duplicates")} sub={tx("Same ISBN, or same title and authors")} end={<Switch checked={skipDup} onChange={setSkipDup} label={tx("Skip duplicates")} />} />
        <Row title={tx("Complete records online")} sub={tx("Title, authors and cover via Google Books, Open Library and BookFinder")} end={<Switch checked={complete} onChange={setComplete} label={tx("Complete")} />} />
      </Card>

      <Label>{tx("Export")}</Label>
      <Card>
        <Row title={tx("All libraries")} sub={allLibs ? txn(libs.length, '{0} library|{0} libraries') : tx("Only “{0}”", [lib.name])} end={<Switch checked={allLibs} onChange={setAllLibs} label={tx("All libraries")} />} />
      </Card>
      <Card>
        <Row icon="file" color="#24a148" title={tx("CSV")} sub={tx("Universal spreadsheet format")} onClick={() => exp('csv')} />
        <Row icon="grid" color="#1d6f42" title={tx("Excel (.xlsx)")} onClick={() => exp('xlsx')} />
        <Row icon="grid" color="#2d9cdb" title={tx("OpenDocument (.ods)")} sub={tx("LibreOffice")} onClick={() => exp('ods')} />
        <Row icon="library" color="#9b51e0" title={tx("Format Book Catalogue (CSV)")} sub={tx("To go back to the original app")} onClick={() => exp('bc')} />
        <Row icon="book" color="#c0841a" title={tx("Calibre (CSV)")} sub={tx("Columns in Calibre format")} onClick={() => exp('calibre')} />
        <Row icon="scan" color="#f2994a" title={tx("ISBN list (.txt)")} sub={tx("In Calibre: Add books › Add from ISBN")} onClick={() => exp('isbn')} />
        <Row icon="key" color="#4f4f4f" title={tx("SQLite database (.db)")} onClick={() => exp('sqlite')} />
        <Row icon="file" color="#8e8e93" title={tx("JSON")} onClick={() => exp('json')} />
        <Row icon="download" color="#2d9cdb" title={tx("Attached ebooks (.zip)")} onClick={() => exp('ebooks')} />
      </Card>
      <Label>{tx("Backup")}</Label>
      <Card>
        <Row icon="cloud" color="#3e7bfa" title={tx("Full backup")} sub={tx("All libraries in one JSON file, to restore via “Import files”")} end={<HelpBackup />} onClick={() => exp('backup')} />
      </Card>

      <Sheet open={!!pending} onClose={() => setPending(null)} title={tx("Import")}
        actions={<><button className="btn text" onClick={() => setPending(null)}>{tx("Cancel")}</button><button className="btn text" onClick={runImport}>{tx("Import")}</button></>}>
        {pending && (
          <>
            <div className="hint">{pending.books.length} {tx("book(s) found in")} {pending.label}{tx(", to add to “")}{lib.name}”.</div>
            <div className="carousel" style={{ padding: '0 24px 12px' }}>
              {pending.books.slice(0, 12).map((b, i) => (
                <div key={i} className="book"><div className="book-title" style={{ marginTop: 0 }}>{b.title || b.isbn}</div><div className="book-author">{(b.authors || []).join(', ')}</div></div>
              ))}
            </div>
          </>
        )}
      </Sheet>

      <Sheet open={isbnOpen} onClose={() => setIsbnOpen(false)} title={tx("ISBN list")}
        actions={<><button className="btn text" onClick={() => setIsbnOpen(false)}>{tx("Close")}</button><button className="btn text" onClick={runIsbnList}>{tx("Look up and add")}</button></>}>
        <div style={{ padding: '0 20px' }}>
          <textarea className="input" style={{ minHeight: 180, borderRadius: 16, background: 'var(--bg)' }} placeholder={'9782070612758\n2-07-061275-1\n…'} value={isbnText} onChange={(e) => setIsbnText(e.target.value)} />
          <div className="hint" style={{ padding: '8px 4px 0' }}>{extractIsbns(isbnText).length} {tx("valid ISBN(s) detected")}</div>
        </div>
      </Sheet>
    </Page>
  )
}

async function pool(items, n, fn) {
  let i = 0
  const worker = async () => { while (i < items.length) { const it = items[i++]; await fn(it) } }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
}
