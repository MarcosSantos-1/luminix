import { Gift } from 'lucide-react'
import { formatMoney } from '../../lib/client-app/format'
import { voucherDiscount, voucherLabel, type ClientVoucher } from '../../lib/client-app/voucher'

/** Review step: her voucher comes already applied; she may keep it for another time. */
export function VoucherToggle({
  voucher,
  baseCents,
  extraCents = 0,
  checked,
  onChange,
}: {
  voucher: ClientVoucher
  baseCents: number
  /** Travel fee of a home visit: charged in full. */
  extraCents?: number
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const total = baseCents + extraCents
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <Gift size={18} aria-hidden />
      <span>
        <strong>Usar meu voucher: {voucherLabel(voucher)}</strong>
        <br />
        <small>
          {checked
            ? `De ${formatMoney(total)} por ${formatMoney(total - voucherDiscount(voucher, baseCents))}`
            : 'Fica guardado para outro horário'}
        </small>
      </span>
    </label>
  )
}
