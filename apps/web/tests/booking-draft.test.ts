import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clearBookingDraft,
  readBookingDraft,
  safeReturnPath,
  saveBookingDraft,
} from '../lib/client-app/booking-draft.ts'

const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  },
})

const draft = {
  slug: 'bela',
  serviceId: 's1',
  day: '2026-12-17',
  time: '09:00',
  professional: null,
}

test('the booking comes back for the same space, for an hour', () => {
  saveBookingDraft(draft, 1_000)
  assert.deepEqual(readBookingDraft('bela', 2_000), draft)
  assert.equal(readBookingDraft('outro', 2_000), null)
  assert.equal(readBookingDraft('bela', 1_000 + 61 * 60_000), null)
  clearBookingDraft()
  assert.equal(readBookingDraft('bela', 2_000), null)
})

test('only returns inside this site are followed', () => {
  assert.equal(safeReturnPath('/c/bela'), '/c/bela')
  for (const value of ['https://x.com', '//x.com', '/\\x.com', 'javascript:alert(1)', null])
    assert.equal(safeReturnPath(value), null)
})
