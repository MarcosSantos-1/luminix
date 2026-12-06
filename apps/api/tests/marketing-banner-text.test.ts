import { describe, expect, it } from 'vitest'

import { treatmentName } from '../src/modules/marketing/ai-routes.js'
import type { Brief } from '../src/modules/marketing/engine/brief.js'
import { pieceTexts } from '../src/modules/marketing/engine/content.js'
import { truthProblems } from '../src/modules/marketing/engine/direction.js'
import type { Direction } from '../src/modules/marketing/engine/types.js'

describe('banner da locação', () => {
  it('fala do tratamento, não da região', () => {
    expect(treatmentName('Depilação a laser: axilas')).toBe('Depilação a laser')
    expect(treatmentName('Depilação a laser - virilha')).toBe('Depilação a laser')
    expect(treatmentName('Ultraformer (rosto)')).toBe('Ultraformer')
    expect(treatmentName('Criolipólise')).toBe('Criolipólise')
  })

  it('peça enxuta: só título, data e uma chamada, sem nome nem logo', () => {
    const brief = {
      business: { name: 'Clínica Belleza' },
      facts: { date: '10/12 a 14/12' },
      media: { logoKey: null },
      request: { minimal: { headline: 'Depilação a laser', cta: 'Agende sua sessão' } },
    } as unknown as Brief
    const direction = {
      copy: {
        kicker: 'Agenda aberta',
        headline: ['Depilação a laser'],
        accent: '',
        subtitle: 'Mais um texto',
        cta: 'Agende sua sessão',
      },
    } as unknown as Direction
    expect(pieceTexts(brief, direction)).toEqual([
      'Depilação a laser',
      '10/12 a 14/12',
      'Agende sua sessão',
    ])
  })

  it('antes e depois só vale com as duas fotos da cliente, e nunca promete resultado', () => {
    const copy = {
      kicker: '',
      headline: ['Antes e depois da limpeza de pele'],
      accent: '',
      subtitle: '',
      cta: 'Agende',
      caption: 'Veja o antes e depois.',
      whatsappMessage: '',
      hashtags: [],
    }
    const base = {
      business: { name: 'X' },
      facts: {},
      service: null,
      request: { instructions: '', occasion: '' },
    }
    const plain = { ...base, request: { ...base.request } } as unknown as Brief
    const pair = { ...base, request: { ...base.request, beforeAfter: true } } as unknown as Brief
    expect(truthProblems(copy as never, plain).length).toBeGreaterThan(0)
    expect(truthProblems(copy as never, pair)).toEqual([])
    expect(
      truthProblems({ ...copy, caption: 'Resultado garantido!' } as never, pair).length,
    ).toBeGreaterThan(0)
    const texts = pieceTexts(
      { ...pair, business: { name: 'X' }, media: { logoKey: 'logo' } } as unknown as Brief,
      { copy } as unknown as Direction,
    )
    expect(texts.slice(0, 2)).toEqual(['Antes', 'Depois'])
  })
})
