import { statSync } from 'node:fs'
const path = process.argv[2]
if (!path) throw new Error('Usage: node scripts/check-apk-size.mjs APK_PATH')
const bytes = statSync(path).size
console.log(`APK: ${(bytes / 1e6).toFixed(2)} MB (${bytes} bytes); target ≤15 MB, maximum 30 MB`)
if (bytes > 30e6) throw new Error('APK exceeds the 30 MB limit')
if (bytes > 15e6) console.warn('::warning::APK exceeds the preferred 15 MB target')
