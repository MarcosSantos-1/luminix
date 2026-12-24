import { expect, it } from 'vitest'
import { messageKind, messageText, verses } from '../src/modules/marketing/engine/message.js'
import { artRequest } from '../src/modules/whatsapp/owner-art.js'

it('tells a message from something that sells', () => {
  expect(messageKind('Faça uma mensagem bíblica do dia')).toBe('bible')
  expect(messageKind('quero um versículo sobre gratidão')).toBe('bible')
  expect(messageKind('faça uma mensagem do dia')).toBe('phrase')
  expect(messageKind('faça uma mensagem de bom dia')).toBe('phrase')
  expect(messageKind('mensagem de promoção do dia')).toBeUndefined()
  expect(messageKind('faça uma arte para o natal')).toBeUndefined()
  for (const text of ['faca uma mensagem biblica do dia', 'manda um versiculo sobre paz'])
    expect(artRequest(text), text).not.toBeNull()
})

it('never lets a verse or its reference be made up', () => {
  const [words, reference] = verses[0]!
  expect(messageText('bible', 'Que a fé renove sua esperança', reference, '').headline).toBe(words)
  const invented = messageText('bible', 'Frase inventada', 'Salmos 999:1', 'mensagem bíblica')
  expect(verses).toContainEqual([invented.headline, invented.reference])
})
