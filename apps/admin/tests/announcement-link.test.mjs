import assert from 'node:assert/strict'
import test from 'node:test'
import { announcementLink } from '../lib/announcement-link.ts'

test('opens app pages in place and https sites in a new tab', () => {
  assert.deepEqual(announcementLink('/c/AB-1234?aba=equipe#topo'), {
    href: '/c/AB-1234?aba=equipe#topo',
    external: false,
  })
  assert.deepEqual(announcementLink('https://luminix.beauty/novidades'), {
    href: 'https://luminix.beauty/novidades',
    external: true,
  })
})

test('has no button without a safe address', () => {
  for (const url of [
    null,
    undefined,
    '',
    '//outro.site/x',
    '/\\outro.site',
    'http://luminix.beauty',
    'javascript:alert(1)',
    'luminix.beauty',
  ])
    assert.equal(announcementLink(url), null, String(url))
})
