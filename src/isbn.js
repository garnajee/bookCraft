// Outils ISBN-10 / ISBN-13.
export const cleanIsbn = (s) => String(s || '').toUpperCase().replace(/[^0-9X]/g, '')

export function isValid10(s) {
  const v = cleanIsbn(s)
  if (!/^\d{9}[\dX]$/.test(v)) return false
  let sum = 0
  for (let i = 0; i < 10; i++) sum += (v[i] === 'X' ? 10 : +v[i]) * (10 - i)
  return sum % 11 === 0
}
export function isValid13(s) {
  const v = cleanIsbn(s)
  if (!/^\d{13}$/.test(v)) return false
  let sum = 0
  for (let i = 0; i < 13; i++) sum += +v[i] * (i % 2 ? 3 : 1)
  return sum % 10 === 0
}
export const isValidIsbn = (s) => isValid10(s) || isValid13(s)
// Comparison key for all spellings of the same ISBN (10/13 digits, spaces, dashes).
export const isbnKey = (s) => isValidIsbn(s) ? to13(s) : ''

export function to13(s) {
  const v = cleanIsbn(s)
  if (isValid13(v)) return v
  if (!isValid10(v)) return v
  const base = '978' + v.slice(0, 9)
  let sum = 0
  for (let i = 0; i < 12; i++) sum += +base[i] * (i % 2 ? 3 : 1)
  return base + ((10 - (sum % 10)) % 10)
}
export function to10(s) {
  const v = cleanIsbn(s)
  if (isValid10(v)) return v
  if (!isValid13(v) || !v.startsWith('978')) return ''
  const base = v.slice(3, 12)
  let sum = 0
  for (let i = 0; i < 9; i++) sum += +base[i] * (10 - i)
  const c = (11 - (sum % 11)) % 11
  return base + (c === 10 ? 'X' : c)
}
// Extracts every ISBN from free text (list, file...).
export function extractIsbns(text) {
  const found = []
  const re = /(97[89][\d\- ]{10,16}|[\d][\d\- ]{8,12}[\dXx])/g
  let m
  while ((m = re.exec(text))) {
    const c = cleanIsbn(m[0])
    if (isValidIsbn(c)) found.push(to13(c))
  }
  return [...new Set(found)]
}
