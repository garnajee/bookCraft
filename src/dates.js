// Publication dates retain their precision and use ISO in storage/import/export.
const valid = (year, month, day) => {
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}
const pad = (n) => String(n).padStart(2, '0')

export function normalizeBookDate(value, locale = 'en-US') {
  const s = String(value ?? '').trim()
  if (/^\d{4}$/.test(s)) return s
  const partial = s.match(/^(\d{1,2})\/(\d{4})$/)
  if (partial && +partial[1] >= 1 && +partial[1] <= 12) return `${partial[2]}-${pad(partial[1])}`
  let m = s.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2})(?:T.*)?)?$/)
  if (m) {
    if (!m[3]) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${pad(m[2])}` : s
    return valid(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : s
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) {
    const [day, month] = locale.toLowerCase().startsWith('fr') ? [+m[1], +m[2]] : [+m[2], +m[1]]
    return valid(+m[3], month, day) ? `${m[3]}-${pad(month)}-${pad(day)}` : s
  }
  // Open Library often supplies a spelled-out English date; avoid Date.parse's ambiguous slash dates.
  const months = ['january janvier jan janv', 'february fevrier feb fev fevr', 'march mars mar', 'april avril apr avr', 'may mai', 'june juin jun', 'july juillet jul juil', 'august aout aug', 'september septembre sep sept', 'october octobre oct', 'november novembre nov', 'december decembre dec']
  const named = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\./g, '').toLowerCase()
  m = named.match(/^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/)
  const reversed = named.match(/^(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-z]+),?\s+(\d{4})$/)
  if (!m && reversed) m = [reversed[0], reversed[2], reversed[1], reversed[3]]
  if (m) {
    const month = months.findIndex((names) => names.split(' ').includes(m[1])) + 1
    if (valid(+m[3], month, +m[2])) return `${m[3]}-${pad(month)}-${pad(m[2])}`
  }
  return s
}

export function formatBookDate(value, locale = 'en-US') {
  const iso = normalizeBookDate(value, locale)
  const m = iso.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/)
  if (!m) return iso
  if (!m[3]) return `${m[2]}/${m[1]}`
  if (!valid(+m[1], +m[2], +m[3])) return iso
  return locale.toLowerCase().startsWith('fr') ? `${m[3]}/${m[2]}/${m[1]}` : `${m[2]}/${m[3]}/${m[1]}`
}
