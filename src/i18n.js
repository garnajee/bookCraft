// Interface language: English or French (Settings › Appearance › Language), system language by default.
// Texts live in locales/en-US.json and locales/fr-FR.json; the key is the English text,
// "{0}", "{1}"… are replaced by the values passed in.
import en from '../locales/en-US.json'
import fr from '../locales/fr-FR.json'

const DICTS = { 'en-US': en, 'fr-FR': fr }
export const LANGUAGES = [['system', 'System'], ['en-US', 'English'], ['fr-FR', 'Français']]

function detect() {
  let chosen
  try { chosen = (JSON.parse(localStorage.getItem('biblio.settings')) || {}).lang } catch { /* default */ }
  if (chosen && DICTS[chosen]) return chosen
  return (navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr-FR' : 'en-US'
}

export const lang = detect()
if (typeof document !== 'undefined') document.documentElement.lang = lang.slice(0, 2)

// Plural: the translation holds "singular|plural" (1 and 0 are singular in French); {0} is the count.
export function txn(n, key, args) {
  const parts = tx(key, args || [n]).split('|')
  return parts.length < 2 ? parts[0] : (lang === 'fr-FR' ? n < 2 : n === 1) ? parts[0] : parts[1]
}

export function tx(key, args) {
  let s = DICTS[lang][key] ?? en[key] ?? key
  if (args) s = s.replace(/\{(\d+)\}/g, (m, i) => (args[i] ?? ''))
  return s
}
