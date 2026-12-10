import { expect, it } from 'vitest'
import { zapster } from '../src/modules/whatsapp/zapster.js'
import { allows } from '../src/modules/whatsapp/provider.js'

it('opens only the support instance to numbers outside the list', async () => {
  const entry = { token: 't', instanceId: 'i', phones: ['5511987654321'] }
  const [support, space] = zapster({
    ZAPSTER_CHANNELS: JSON.stringify([
      { ...entry, hook: 'a'.repeat(32) },
      {
        ...entry,
        hook: 'b'.repeat(32),
        clinicId: '00000000-0000-0000-0000-000000000001',
        identityId: '00000000-0000-0000-0000-000000000002',
      },
    ]),
  })
  expect(allows(support!, '5511911112222')).toBe(true)
  expect(allows(space!, '5511911112222')).toBe(false)
  await expect(space!.send({ number: '5511911112222', text: 'x' }, 'r')).rejects.toThrow(
    'outside pilot',
  )
})
