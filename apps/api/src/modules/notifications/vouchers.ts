import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'

export type AutomaticVoucher = {
  type: 'percent' | 'fixed' | 'service'
  value: number
  expiresOn: string
  serviceName: string | null
  /** Written by the space; goes in the voucher message. */
  note?: string
}

/**
 * The voucher the space gives by itself on this occasion, issued on the first call (a real
 * client voucher, chosen later when booking) and returned by the next ones.
 */
export async function automaticVoucher(
  pool: TenantPool,
  clinicId: string,
  clientId: string,
  reason: 'birthday' | 'winback',
): Promise<AutomaticVoucher | null> {
  const connection = await pool.connect()
  try {
    // The function locks the client until the transaction ends: one statement, one voucher.
    const { rows } = await connection.query('SELECT luminix.automatic_voucher($1, $2, $3) AS v', [
      clinicId,
      clientId,
      reason,
    ])
    return (rows[0]?.v as AutomaticVoucher | null) ?? null
  } finally {
    connection.release()
  }
}

/**
 * Meta only accepts the separate birthday, "saudade" and voucher messages on the official number
 * after the templates are approved; the secret is switched on then.
 */
export const clientTemplatesReady = (env = process.env) => env.WHATSAPP_CLIENT_TEMPLATES === '1'

/** "15% de desconto, válido até 08/01/2027". */
export function voucherDetail(voucher: Omit<AutomaticVoucher, 'note'>) {
  const what =
    voucher.type === 'service'
      ? `${voucher.serviceName ?? 'um serviço'} grátis`
      : voucher.type === 'percent'
        ? `${voucher.value}% de desconto`
        : `${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(voucher.value / 100)} de desconto`
  const until = voucher.expiresOn.slice(0, 10).split('-').reverse().join('/')
  return `${what}, válido até ${until}`
}

/** One sentence, usable inside a template variable (no line breaks). */
export function voucherLine(voucher: AutomaticVoucher) {
  return [`Você ganhou um voucher de ${voucherDetail(voucher)}.`, voucher.note?.trim()]
    .filter(Boolean)
    .join(' ')
}
