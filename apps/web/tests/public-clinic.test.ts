import assert from 'node:assert/strict'
import test from 'node:test'
import {
  categoryIntroduction,
  clientAreaTheme,
  groupServices,
  homeServices,
  publicLink,
  showcaseServices,
  whatsappLink,
} from '../lib/public-clinic.ts'
import { getPreviewClinic } from '../lib/preview-clinic.ts'

test('public contact links accept only expected protocols and social destinations', () => {
  assert.equal(publicLink('@studio.bela', 'instagram'), 'https://www.instagram.com/studio.bela/')
  assert.equal(publicLink('https://instagram.com.evil.test/user', 'instagram'), null)
  assert.equal(publicLink('https://evil.test', 'facebook'), null)
  for (const value of [
    'javascript:alert(1)',
    'data:text/html,test',
    'https://user:password@example.com',
  ])
    assert.equal(publicLink(value, 'website'), null)
  assert.equal(publicLink('example.com', 'website'), 'https://example.com/')
  assert.equal(whatsappLink('+5511999999999'), 'https://wa.me/5511999999999')
  assert.equal(whatsappLink('javascript:alert(1)'), null)
})
test('categories preserve services, prices and distinct introductions without raw category IDs', () => {
  const groups = groupServices(getPreviewClinic('demonstracao')!.services)
  assert.equal(groups.length, 4)
  assert.equal(groups[0].items.length, 2)
  assert.equal(groups[0].items[0].priceType, 'from')
  assert.notEqual(
    categoryIntroduction('Estética facial'),
    categoryIntroduction('Bem-estar corporal'),
  )
  assert.match(categoryIntroduction('Unhas'), /detalhes/)
  assert.deepEqual(groupServices([]), [])
})

test('showcase keeps the selected order and fills up to four with other categories', () => {
  const clinic = getPreviewClinic('demonstracao')!
  const featured = showcaseServices(clinic)
  assert.deepEqual(
    featured.map(({ id }) => id),
    ['demo-5', 'demo-6', 'demo-1', 'demo-3'],
  )
  assert.equal(
    new Set(showcaseServices({ ...clinic, featured: [] }).map(({ category }) => category)).size,
    4,
  )
  assert.deepEqual(showcaseServices({ ...clinic, services: [] }), [])
})

test('client area home mixes categories and keeps pinned services first', () => {
  const service = (id: string, category: string) => ({
    id,
    name: id,
    category,
    description: null,
    priceCents: 1000,
    priceType: 'fixed' as const,
    durationMinutes: 30,
    bookingMode: 'instant',
  })
  const services = [
    ...Array.from({ length: 8 }, (_, index) => service(`dep-${index}`, 'Depilação')),
    service('facial-1', 'Facial'),
    service('corpo-1', 'Corporal'),
    service('unha-1', 'Unhas'),
  ]
  for (const seed of [1, 7, 42, 999]) {
    const picked = homeServices({ services }, 6, seed)
    assert.equal(picked.length, 6)
    assert.equal(new Set(picked.map((item) => item.id)).size, 6)
    // All four categories show before a second depilação.
    assert.equal(new Set(picked.slice(0, 4).map((item) => item.category)).size, 4)
  }
  assert.deepEqual(
    homeServices({ services }, 6, 3).map((item) => item.id),
    homeServices({ services }, 6, 3).map((item) => item.id),
  )
  const pinned = homeServices({ services, clientApp: { services: ['unha-1', 'missing'] } }, 6, 5)
  assert.equal(pinned[0]!.id, 'unha-1')
  assert.equal(pinned.filter((item) => item.id === 'unha-1').length, 1)
  assert.equal(clientAreaTheme({ theme: 'azul', clientApp: { theme: 'salmao' } }), 'salmao')
  assert.equal(clientAreaTheme({ theme: 'azul', clientApp: { theme: '' } }), 'azul')
  assert.equal(clientAreaTheme({ theme: 'azul', clientApp: { theme: 'x' } }), 'azul')
})
