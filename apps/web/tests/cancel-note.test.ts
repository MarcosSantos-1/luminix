import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cancelLoss,
  cancelMoneyNote,
  pixDepositLoss,
  type CancelPreview,
} from '../lib/client-app/cancel-note.ts'

const money = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`
const base: CancelPreview = { paidCents: null, refundCents: null, package: false, closed: false }

test('late Pix cancel where the space keeps the deposit: she is warned she loses it', () => {
  const preview: CancelPreview = {
    ...base,
    late: true,
    pixDepositCents: 4500,
    pixReturnCents: 0,
    pixState: 'confirmed',
  }
  assert.equal(cancelLoss(preview), 4500)
  assert.match(cancelMoneyNote(preview, money) ?? '', /você perde o sinal de R\$ 45,00/)
})

test('in time: nothing is lost and she is told the space will refund, with a friendly contact line', () => {
  const preview: CancelPreview = {
    ...base,
    late: false,
    pixDepositCents: 4500,
    pixReturnCents: 4500,
    pixState: 'confirmed',
  }
  assert.equal(cancelLoss(preview), 0)
  const note = cancelMoneyNote(preview, money) ?? ''
  assert.match(note, /O espaço vai estornar R\$ 45,00/)
  assert.match(note, /Em caso de dúvidas, entre em contato com o espaço/)
})

test('part kept: says how much is refunded and how much stays', () => {
  const preview: CancelPreview = {
    ...base,
    late: true,
    pixDepositCents: 4500,
    pixReturnCents: 2250,
    pixState: 'confirmed',
  }
  assert.equal(cancelLoss(preview), 2250)
  assert.match(
    cancelMoneyNote(preview, money) ?? '',
    /estorna R\$ 22,50 por Pix e fica com R\$ 22,50/,
  )
})

test('a Pix she reported but the space has not checked still counts as at risk', () => {
  const preview: CancelPreview = {
    ...base,
    late: true,
    pixDepositCents: 4500,
    pixReturnCents: 0,
    pixState: 'reported',
  }
  assert.equal(cancelLoss(preview), 4500)
  assert.match(cancelMoneyNote(preview, money) ?? '', /ainda vai conferir o seu Pix/)
})

test('a deposit not paid yet: nothing to lose', () => {
  const preview: CancelPreview = {
    ...base,
    late: true,
    pixDepositCents: 4500,
    pixReturnCents: 0,
    pixState: 'awaiting',
  }
  assert.equal(cancelLoss(preview), 0)
  assert.match(cancelMoneyNote(preview, money) ?? '', /ainda não pagou o sinal/)
})

test('paid in the app after the deadline: the part the space keeps is the loss', () => {
  const preview: CancelPreview = { ...base, late: true, paidCents: 5000, refundCents: 0 }
  assert.equal(cancelLoss(preview), 5000)
  assert.equal(cancelLoss({ ...preview, refundCents: 5000 }), 0)
})

test('Pix deposit before booking: a late cancel and a no-show are told with their own rules', () => {
  const note = (lateChangePercent: number, noShowPercent: number) =>
    pixDepositLoss(4000, { lateChangePercent, noShowPercent }, money)
  assert.equal(
    note(0, 100),
    'Se cancelar depois desse prazo, o espaço devolve o sinal. Se faltar sem avisar, fica com todo o sinal (R$ 40,00).',
  )
  assert.equal(
    note(50, 100),
    'Se cancelar depois desse prazo, o espaço fica com R$ 20,00 do sinal. Se faltar sem avisar, fica com todo o sinal (R$ 40,00).',
  )
  assert.equal(
    note(50, 0),
    'Se cancelar depois desse prazo, o espaço fica com R$ 20,00 do sinal. Se faltar sem avisar, devolve o sinal.',
  )
  assert.equal(
    note(100, 100),
    'Se cancelar depois desse prazo ou faltar sem avisar, o espaço fica com todo o sinal (R$ 40,00).',
  )
  assert.equal(note(0, 0), 'Se cancelar depois do prazo ou faltar, o espaço devolve o sinal.')
  assert.equal(pixDepositLoss(4000, null, money), note(0, 0))
})
