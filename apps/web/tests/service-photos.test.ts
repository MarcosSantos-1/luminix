import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import catalog from '../../admin/lib/service-catalog.json' with { type: 'json' }
import { servicePhotoKey } from '@luminix/contracts/service-photo'
import { serviceDisplayPhotos } from '../lib/clinic-categories.ts'
import { getPreviewClinic } from '../lib/preview-clinic.ts'
import { allGalleryPhotos } from '../lib/public-clinic.ts'

test('cada serviço do catálogo tem foto na web e no app', () => {
  for (const { nome: name, categoria: category } of catalog) {
    const key = servicePhotoKey({ name, category })
    assert.ok(key, name)
    assert.ok(existsSync(new URL(`../public/clinic/categories/${key}.webp`, import.meta.url)), name)
    assert.ok(
      existsSync(new URL(`../../mobile-client/assets/services/${key}.jpg`, import.meta.url)),
      name,
    )
    if (name.startsWith('Depilação a laser')) assert.equal(key, 'depilacao-3')
  }
})

test('distingue procedimentos, público e categoria padrão', () => {
  const photo = (category: string, name: string) => servicePhotoKey({ category, name })
  assert.equal(photo('Estética facial', 'Peeling químico'), 'estetica-facial')
  assert.equal(photo('Estética facial', 'Limpeza de pele profunda'), 'estetica-facial')
  assert.equal(photo('Estética facial', 'Peeling de diamante'), 'estetica-facial-2')
  assert.equal(photo('Tatuagem', 'REMOCAO A LASER'), 'tatuagem-3')
  assert.equal(photo('Estética avançada', 'Laser de CO₂'), 'estetica-avancada-3')
  assert.equal(photo('Cabelo', 'Botox capilar'), 'cabelo')
  assert.equal(photo('Cabelo', 'Corte masculino'), 'cabelo-2')
  assert.equal(servicePhotoKey({ category: 'Cabelo', name: 'Corte', audience: 'men' }), 'cabelo-2')
  assert.equal(servicePhotoKey({ category: 'Cabelo', name: 'Corte' }, 'barbearia'), 'cabelo-2')
  assert.equal(photo('Outros', 'Personalizado'), null)
})

test('preserva uploads e mantém os padrões fora da galeria do espaço', () => {
  const demo = getPreviewClinic('demonstracao')!
  const [first, second] = demo.services
  const clinic = {
    ...demo,
    featured: [],
    servicePhotos: [{ serviceId: first.id, photoUrl: '/propria.jpg' }],
  }
  const photos = serviceDisplayPhotos(clinic)
  assert.equal(photos.get(first.id), '/propria.jpg')
  assert.ok(photos.get(second.id)?.startsWith('/clinic/categories/'))
  assert.ok(!allGalleryPhotos(clinic).includes(photos.get(second.id)!))
})
