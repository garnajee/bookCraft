import test from 'node:test'
import assert from 'node:assert/strict'
import { formatBookDate, normalizeBookDate } from '../src/dates.js'

test('publication date display follows French and English app language', () => {
  assert.equal(formatBookDate('2026-12-02', 'fr-FR'), '02/12/2026')
  assert.equal(formatBookDate('2026-12-02', 'en-US'), '12/02/2026')
  assert.equal(formatBookDate('2026-12-02T00:00:01Z', 'fr-FR'), '02/12/2026')
  assert.equal(formatBookDate('December 2, 2026', 'en-US'), '12/02/2026')
  assert.equal(formatBookDate('2 décembre 2026', 'fr-FR'), '02/12/2026')
  assert.equal(formatBookDate('Dec. 2, 2026', 'en-US'), '12/02/2026')
})
test('localized editing normalizes to stable ISO values', () => {
  assert.equal(normalizeBookDate('02/12/2026', 'fr-FR'), '2026-12-02')
  assert.equal(normalizeBookDate('12/02/2026', 'en-US'), '2026-12-02')
  assert.equal(normalizeBookDate('2026-12-02', 'en-US'), '2026-12-02')
  assert.equal(normalizeBookDate('29/02/2024', 'fr-FR'), '2024-02-29')
  assert.equal(normalizeBookDate('29/02/2023', 'fr-FR'), '29/02/2023')
  assert.equal(normalizeBookDate('12/2026', 'fr-FR'), '2026-12')
})
test('partial publication dates never acquire invented days', () => {
  for (const locale of ['fr-FR', 'en-US']) {
    assert.equal(formatBookDate('2026', locale), '2026')
    assert.equal(formatBookDate('2026-12', locale), '12/2026')
    assert.equal(formatBookDate('', locale), '')
    assert.equal(formatBookDate('unknown', locale), 'unknown')
    assert.equal(formatBookDate('2026-02-31', locale), '2026-02-31')
  }
})
