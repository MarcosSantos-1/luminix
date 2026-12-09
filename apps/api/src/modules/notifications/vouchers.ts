import type { TenantPool } from '../../shared/tenant/clinic-transaction.js'

export type AutomaticVoucher = {
  type: 'percent' | 'fixed' | 'service'
  value: number
  expiresOn: string
  serviceName: string | null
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

/** One sentence, usable inside a template variable (no line breaks). */
export function voucherLine(voucher: AutomaticVoucher) {
  const what =
    voucher.type === 'service'
      ? `${voucher.serviceName ?? 'um serviço'} grátis`
      : voucher.type === 'percent'
        ? `${voucher.value}% de desconto`
        : `${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(voucher.value / 100)} de desconto`
  const until = voucher.expiresOn.slice(0, 10).split('-').reverse().join('/')
  return `Você ganhou um voucher de ${what}, válido até ${until}.`
}
