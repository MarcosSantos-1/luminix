export type CancelPreview = {
  /** The deadline to change without cost has passed. */
  late?: boolean
  /** The last moment to cancel with no cost (ISO) and how long before the visit that is. */
  deadlineAt?: string
  noticeMinutes?: number
  paidCents: number | null
  refundCents: number | null
  package: boolean
  /** Past the deadline (or not allowed here): only the space can cancel. */
  closed: boolean
  /** Sinal already paid to the space's own Pix, and what the rule sends back. */
  pixDepositCents?: number | null
  pixReturnCents?: number | null
  /** The deposit of that Pix: paid and checked, told by her but not checked, or not paid yet. */
  pixState?: 'confirmed' | 'reported' | 'awaiting'
}

/** The money the space keeps if she cancels now (what she would lose). */
export function cancelLoss(preview: CancelPreview | null | undefined) {
  if (!preview || preview.closed) return 0
  const { pixDepositCents: pix, paidCents: paid, refundCents: back } = preview
  if (pix != null) {
    if (preview.pixState === 'awaiting') return 0
    return Math.max(0, pix - (preview.pixReturnCents ?? pix))
  }
  if (paid == null || back == null) return 0
  return Math.max(0, paid - back)
}

const ask = 'Em caso de dúvidas, entre em contato com o espaço.'

/** What canceling does with the money, said before she confirms. Null: could not be checked. */
export function cancelMoneyNote(preview: CancelPreview | null, money: (cents: number) => string) {
  if (!preview) return 'Se você pagou pelo app, o estorno segue a regra de cancelamento do espaço.'
  if (preview.closed) return 'Este espaço não permite cancelar por aqui.'
  const { paidCents: paid, refundCents: back, pixDepositCents: pix } = preview
  if (pix != null) {
    const returns = preview.pixReturnCents ?? pix
    if (preview.pixState === 'awaiting')
      return preview.late
        ? `Você ainda não pagou o sinal de ${money(pix)}, então não há valor a perder. Se já pagou, fale com o espaço antes de cancelar.`
        : 'Você ainda não pagou o sinal. Nada será cobrado.'
    const check = preview.pixState === 'reported' ? ' O espaço ainda vai conferir o seu Pix.' : ''
    if (returns >= pix)
      return `O espaço vai estornar ${money(returns)} do seu sinal por Pix.${check} ${ask}`
    if (returns > 0)
      return `O prazo sem custo já passou. O espaço estorna ${money(returns)} por Pix e fica com ${money(pix - returns)} do sinal.${check} ${ask}`
    return `O prazo sem custo já passou e, pela regra do espaço, você perde o sinal de ${money(pix)}.${check}`
  }
  if (paid == null || back == null)
    return preview.package ? 'A sessão volta para o seu pacote.' : null
  const when = 'No Pix volta na hora; no cartão, em alguns dias.'
  if (back >= paid) return `Vamos estornar ${money(back)} para você. ${when}`
  if (back > 0)
    return `O prazo sem custo já passou. Vamos estornar ${money(back)} dos ${money(paid)} pagos; o espaço fica com ${money(paid - back)}. ${when}`
  return `O prazo sem custo já passou. Não há estorno: o espaço fica com os ${money(paid)} pagos.`
}

/** What the space keeps of a Pix deposit: a late cancel and a no-show have separate rules. */
export function pixDepositLoss(
  deposit: number,
  retention: { lateChangePercent: number; noShowPercent: number } | null | undefined,
  money: (cents: number) => string,
) {
  const late = Math.round((deposit * (retention?.lateChangePercent ?? 0)) / 100)
  const missed = Math.round((deposit * (retention?.noShowPercent ?? 0)) / 100)
  const kept = (cents: number) =>
    cents >= deposit ? `todo o sinal (${money(cents)})` : `${money(cents)} do sinal`
  if (!late && !missed) return 'Se cancelar depois do prazo ou faltar, o espaço devolve o sinal.'
  if (late === missed)
    return `Se cancelar depois desse prazo ou faltar sem avisar, o espaço fica com ${kept(late)}.`
  return `Se cancelar depois desse prazo, o espaço ${late ? `fica com ${kept(late)}` : 'devolve o sinal'}. Se faltar sem avisar, ${missed ? `fica com ${kept(missed)}` : 'devolve o sinal'}.`
}

/** "8 horas antes", "1 dia antes", "na hora": how long before the visit she can still cancel. */
export function noticeText(minutes: number) {
  if (minutes <= 0) return 'até a hora do atendimento'
  if (minutes < 60) return `${minutes} minutos antes`
  const hours = minutes / 60
  if (hours < 24 || hours % 24) {
    const whole = Math.round(hours * 10) / 10
    return `${String(whole).replace('.', ',')} ${whole === 1 ? 'hora' : 'horas'} antes`
  }
  const days = hours / 24
  return `${days} ${days === 1 ? 'dia' : 'dias'} antes`
}

/** "quinta-feira, 17/12, às 09:00" in the space's time (São Paulo). */
export function deadlineText(iso: string) {
  const at = new Date(iso)
  const day = at.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })
  const time = at.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  })
  return `${day}, às ${time}`
}
