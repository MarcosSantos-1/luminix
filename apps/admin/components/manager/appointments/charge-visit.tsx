'use client'

import { Button } from '@heroui/react'
import { AlertTriangle, Check, Clock3, CreditCard, LogIn } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { MoneyField } from '@/components/ui/fields'
import { money, moneyInput, parseMoney } from '../business/format'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import { methods, payment } from './complete-visit'
import { canSetFinalPrice, serviceTitle, type AppointmentView } from './model'

/**
 * Money at the desk outside "Concluir": at check-in (where "a combinar"/"a partir de" get their
 * amount and may be charged on arrival) or "Registrar pagamento" at any time, also before the
 * visit. One request: the agreed amount, the payment and the check-in are saved together.
 */
export function ChargeVisit({
  api,
  item,
  intent,
  back,
  onDone,
}: {
  api: ClinicApi
  item: AppointmentView
  intent: 'checkin' | 'pay'
  back: ReactNode
  onDone: (message: string) => void
}) {
  const due = payment(item)
  const pk = item.package ?? null
  const variable = canSetFinalPrice(item)
  const paidSoFar = item.paidCents ?? 0
  const [agreed, setAgreed] = useState(
    variable && item.priceType === 'from' ? moneyInput(item.priceCents ?? 0) : '',
  )
  const agreedCents = variable ? parseMoney(agreed) : null
  // Agreed at R$ 0,00: nothing to charge, so no payment is asked.
  const free = variable && agreedCents === 0 && !paidSoFar
  // Already covered (a deposit or an earlier payment): nothing to ask unless the value goes up.
  const settled = variable && paidSoFar > 0 && agreedCents === paidSoFar
  const owed = pk
    ? (pk.dueNowCents ?? 0)
    : variable
      ? Math.max(0, (agreedCents ?? 0) - paidSoFar)
      : due.remaining
  const ceiling = pk ? (pk.remainingCents ?? 0) : owed
  // At check-in the client may prefer to pay at the end: that is fine.
  const [now, setNow] = useState(intent === 'pay')
  const [cash, setCash] = useState(owed ? moneyInput(owed) : '')
  const [method, setMethod] = useState('pix')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const charging = now && !free && !settled
  const cents = charging ? (parseMoney(cash) ?? 0) : 0

  async function save() {
    if (variable && (agreedCents == null || !agreed.trim())) {
      setError(
        intent === 'checkin'
          ? 'Informe o valor combinado, ou faça o check-in sem definir.'
          : 'Informe o valor combinado.',
      )
      return
    }
    if (variable && (agreedCents ?? 0) < paidSoFar) {
      setError('O valor não pode ficar abaixo do que já foi pago.')
      return
    }
    if (charging && !cents) {
      setError('Informe quanto foi pago.')
      return
    }
    if (charging && cents > ceiling) {
      setError(`O valor passa do que falta receber (${money(ceiling)}).`)
      return
    }
    setBusy(true)
    setError('')
    // "A partir de" left at the starting price with nothing paid now: it stays open.
    const untouched =
      item.priceType === 'from' &&
      !item.priceAgreed &&
      !charging &&
      agreedCents === (item.priceCents ?? 0)
    const body = {
      ...(variable && agreedCents != null && !untouched ? { agreedPriceCents: agreedCents } : {}),
      ...(cents
        ? {
            payment: {
              amountCents: cents,
              method,
              description: (pk
                ? `Parcela ${pk.name} (${pk.session}/${pk.total}) · ${item.client}`
                : `${item.service} · ${item.client}`
              ).slice(0, 160),
            },
          }
        : {}),
    }
    try {
      await api.put(`appointments/${item.id}/${intent === 'checkin' ? 'check-in' : 'charge'}`, body)
      const first = item.client.split(' ')[0]
      onDone(
        intent === 'checkin'
          ? `${item.client} chegou${cents ? ` · ${money(cents)} recebido` : ''}.`
          : settled
            ? `Valor final de ${first} confirmado.`
            : free
              ? `Atendimento de ${first} sem cobrança.`
              : `Pagamento de ${money(cents)} de ${first} registrado.`,
      )
    } catch (caught) {
      setBusy(false)
      setError(
        caught instanceof ClinicApiError && caught.status === 409
          ? 'O valor não pode ficar abaixo do que já foi pago.'
          : caught instanceof ClinicApiError && caught.status === 400 && pk
            ? 'O pagamento passa do saldo do pacote.'
            : 'Não foi possível salvar. Tente de novo.',
      )
    }
  }

  async function plainCheckIn() {
    setBusy(true)
    setError('')
    try {
      await api.put(`appointments/${item.id}/check-in`, {})
      onDone(`${item.client} chegou.`)
    } catch {
      setBusy(false)
      setError('Não foi possível salvar. Tente de novo.')
    }
  }

  return (
    <section className="apt-step cv" aria-label={intent === 'checkin' ? 'Check-in' : 'Pagamento'}>
      {back}
      <header className="cv-head">
        <h3>{intent === 'checkin' ? '👋 Check-in' : '💰 Registrar pagamento'}</h3>
        <p>{serviceTitle(item)}</p>
      </header>

      {variable ? (
        <div className="cv-agreed">
          <MoneyField
            label={
              item.priceType === 'from'
                ? `💬 Valor final (a partir de ${money(item.priceCents ?? 0)})`
                : '💬 Valor combinado'
            }
            autoFocus
            allowZero
            description="Quem define é o espaço. O que já foi pago é descontado."
            value={agreed}
            onChange={(value) => {
              setAgreed(value)
              setError('')
              const next = Math.max(0, (parseMoney(value) ?? 0) - paidSoFar)
              setCash(next ? moneyInput(next) : '')
            }}
          />
        </div>
      ) : (
        <div className="cv-due">
          <span className="cv-due-label">
            {pk
              ? pk.plan === 'per_visit'
                ? 'Parcela desta sessão'
                : 'Saldo do pacote'
              : 'A receber'}
          </span>
          <strong>{money(owed)}</strong>
        </div>
      )}

      {free || settled ? (
        <p className="settings-muted" role="note">
          {free
            ? 'Sem cobrança neste atendimento.'
            : `Já está pago (${money(paidSoFar)}). Se ficou mais caro, mude o valor final.`}
        </p>
      ) : null}

      {intent === 'checkin' && !free && !settled ? (
        <div className="cv-choice" role="radiogroup" aria-label="Quando cobrar">
          {(
            [
              [true, CreditCard, 'Cobrar agora', 'Na entrada'],
              [false, Clock3, 'Cobrar no final', 'Ao concluir o atendimento'],
            ] as const
          ).map(([id, Icon, title, hint]) => (
            <button
              key={String(id)}
              type="button"
              role="radio"
              aria-checked={now === id}
              data-tone={id ? 'full' : 'later'}
              onClick={() => {
                setNow(id)
                setError('')
              }}
            >
              <span className="cv-choice-icon" aria-hidden>
                <Icon size={22} />
              </span>
              <strong>{title}</strong>
              <small>{hint}</small>
              <span className="cv-choice-mark" aria-hidden />
            </button>
          ))}
        </div>
      ) : null}

      {charging ? (
        <>
          <MoneyField
            label="Valor recebido"
            description={
              ceiling > owed ? `Pode receber até ${money(ceiling)} (saldo do pacote).` : undefined
            }
            value={cash}
            onChange={(value) => {
              setCash(value)
              setError('')
            }}
          />
          <div className="cv-methods" role="radiogroup" aria-label="Forma de pagamento">
            {methods.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={method === entry.id}
                onClick={() => setMethod(entry.id)}
              >
                <span aria-hidden>{entry.emoji}</span> {entry.label}
              </button>
            ))}
          </div>
          {owed - cents > 0 ? (
            <p className="cv-alert" role="note">
              <AlertTriangle size={17} aria-hidden />
              <span>
                <strong>{money(owed - cents)} fica a receber</strong> e aparece no Financeiro até
                ser registrado.
              </span>
            </p>
          ) : null}
        </>
      ) : null}

      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="cv-foot">
        {intent === 'checkin' && variable ? (
          <Button variant="ghost" isDisabled={busy} onPress={() => void plainCheckIn()}>
            Definir depois
          </Button>
        ) : (
          <span />
        )}
        <Button className="sh-primary cv-finish" isDisabled={busy} onPress={() => void save()}>
          {intent === 'checkin' ? <LogIn size={19} aria-hidden /> : <Check size={19} aria-hidden />}
          {busy
            ? 'Salvando…'
            : intent === 'checkin'
              ? cents
                ? `Check-in e receber ${money(cents)}`
                : 'Confirmar check-in'
              : free
                ? 'Salvar sem cobrança'
                : settled
                  ? 'Salvar valor final'
                  : 'Confirmar pagamento'}
        </Button>
      </div>
    </section>
  )
}
