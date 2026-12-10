import { expect, it } from 'vitest'
import { clipWords, treatmentName } from '../src/modules/marketing/engine/treatment.js'

it('names the treatment only, never cutting it in the middle of a phrase', () => {
  expect(treatmentName('Remoção de micropigmentação a laser por sessão')).toBe(
    'Remoção de micropigmentação a laser',
  )
  expect(treatmentName('Depilação a laser: axilas')).toBe('Depilação a laser')
  expect(clipWords('Remoção de micropigmentação a laser por sessão', 40)).toBe(
    'Remoção de micropigmentação a laser',
  )
  expect(clipWords('Limpeza de pele', 40)).toBe('Limpeza de pele')
})
