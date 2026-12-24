import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clinicJsonLd, clinicSearchTitle } from '../lib/clinic-seo.ts'
import type { PublicClinic } from '../lib/public-clinic.ts'

const clinic = {
  slug: 'studio',
  name: 'Studio </script>',
  spaceCategory: 'barbearia',
  location: null,
  services: [],
  logoUrl: null,
  whatsapp: null,
} as unknown as PublicClinic

test('search title uses the city only when the address is shown', () => {
  assert.equal(clinicSearchTitle(clinic), 'Studio </script> · Barbearia')
  const located = { ...clinic, location: { city: 'Santos' } } as PublicClinic
  assert.equal(clinicSearchTitle(located), 'Studio </script> · Barbearia em Santos')
})

test('structured data cannot break out of its script tag and hides what is private', () => {
  const data = clinicJsonLd(clinic, 'https://luminix.beauty')
  assert.ok(!data.includes('<'))
  const parsed = JSON.parse(data)
  assert.equal(parsed.name, 'Studio </script>')
  assert.equal(parsed.address, undefined)
  assert.equal(parsed.telephone, undefined)
})
