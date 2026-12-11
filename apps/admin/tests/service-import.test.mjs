import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyImport, planImport } from '../lib/service-import.ts'

const service = (name, extra = {}) => ({
  name,
  category: 'Estética facial',
  priceCents: 10000,
  priceType: 'fixed',
  durationMinutes: 60,
  ...extra,
})
const found = (name, extra = {}) => ({
  name,
  category: 'Estética facial',
  price: null,
  priceFrom: false,
  durationMinutes: null,
  match: null,
  ...extra,
})

test('updates a selected service, adds from the catalog or as own, and skips repeats', () => {
  const services = [service('Limpeza de pele'), service('Avaliação', { evaluation: true })]
  const rows = planImport(
    [
      found('Limpeza profunda', { match: 'Limpeza de pele', price: 150 }),
      found('peeling quimico', { price: 200, durationMinutes: 900 }),
      found('Ritual da casa'),
      found('RITUAL  DA CASA', { price: 99 }),
      found('Avaliação', { price: 50 }),
    ],
    services,
    ['Peeling químico'],
  )
  assert.deepEqual(
    rows.map((row) => [row.kind, row.name, row.catalogName, row.priceCents]),
    [
      ['update', 'Limpeza de pele', null, 15000],
      ['add', 'Peeling químico', 'Peeling químico', 20000],
      ['add', 'Ritual da casa', null, null],
    ],
  )
  const next = applyImport(rows, services, (row) =>
    service(row.name, { priceCents: 0, priceType: 'quote' }),
  )
  assert.deepEqual(
    next.map((item) => [item.name, item.priceCents, item.priceType, item.durationMinutes]),
    [
      ['Limpeza de pele', 15000, 'fixed', 60],
      ['Avaliação', 10000, 'fixed', 60],
      ['Peeling químico', 20000, 'fixed', 300],
      ['Ritual da casa', 0, 'quote', 60],
    ],
  )
})

test('respects the limit of services and never invents a price', () => {
  const rows = planImport([found('A'), found('B', { price: -3 })], [], [])
  assert.equal(rows[1].priceCents, null)
  assert.equal(applyImport(rows, [], (row) => service(row.name), 1).length, 1)
})

test('a second photo only brings what is new or has another price', () => {
  const services = [service('Limpeza de pele'), service('Drenagem')]
  const rows = planImport(
    [found('limpeza de pele', { price: 100 }), found('Drenagem'), found('Banho de lua')],
    services,
    [],
  )
  assert.deepEqual(
    rows.map((row) => row.kind),
    ['same', 'same', 'add'],
  )
  const next = applyImport(rows, services, (row) => service(row.name))
  assert.deepEqual(
    next.map((item) => item.name),
    ['Limpeza de pele', 'Drenagem', 'Banho de lua'],
  )
})
