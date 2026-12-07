export type CancelPreview = {
  paidCents: number | null
  refundCents: number | null
  package: boolean
  /** Past the deadline (or not allowed here): only the space can cancel. */
  closed: boolean
}

/** What canceling does with the money, said before she confirms. Null: could not be checked. */
export function cancelMoneyNote(preview: CancelPreview | null, money: (cents: number) => string) {
  if (!preview) return 'Se você pagou pelo app, o estorno segue a regra de cancelamento do espaço.'
  if (preview.closed)
    return 'O prazo para cancelar por aqui já passou. Fale com o espaço para saber o que acontece com o que você pagou.'
  const { paidCents: paid, refundCents: back } = preview
  if (paid == null || back == null)
    return preview.package ? 'A sessão volta para o seu pacote.' : null
  const when = 'No Pix volta na hora; no cartão, em alguns dias.'
  if (back >= paid) return `Vamos estornar ${money(back)} para você. ${when}`
  if (back > 0)
    return `O prazo sem custo já passou. Vamos estornar ${money(back)} dos ${money(paid)} pagos; o espaço fica com ${money(paid - back)}. ${when}`
  return `O prazo sem custo já passou. Não há estorno: o espaço fica com os ${money(paid)} pagos.`
}
