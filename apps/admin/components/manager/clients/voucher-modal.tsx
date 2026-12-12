'use client'

import { Button, toast } from '@heroui/react'
import { ChevronDown, Clock, Gift, Search, TicketPercent } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { fitsAudience, type Service } from '../business/catalog-model'
import {
  DateInputField,
  MoneyField,
  SearchInput,
  SelectField,
  TextAreaField,
  TextInputField,
} from '@/components/ui/fields'
import { localDate } from '../appointments/model'
import { dateBr, money, parseMoney } from '../business/format'
import { QuickModal } from '../quick-modal'
import { ClientPicker, type ClientChoice } from './client-picker'
import './clients.css'
import type { ClinicApi } from '../settings/clinic-api'

export type ClientVoucher = {
  id: string
  discount_type: 'fixed' | 'percent' | 'service'
  discount_value: number
  /** "Serviço grátis": the service it pays for. */
  service_id?: string | null
  service_name?: string | null
  expires_on: string
  status: 'available' | 'expired' | 'used'
  created_at?: string
}

export function voucherDiscount({ discount_type, discount_value, service_name }: ClientVoucher) {
  if (discount_type === 'service') return `${service_name ?? 'Serviço'} grátis`
  return discount_type === 'percent' ? `${discount_value}%` : money(discount_value)
}

function durationText(minutes: number) {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours ? `${hours}h${rest ? String(rest).padStart(2, '0') : ''}` : `${rest} min`
}

/** Escolher o serviço do voucher: busca, preço e duração; tocar já escolhe. */
function ServicePickerModal({
  services,
  sex,
  onPick,
  onClose,
}: {
  services: Service[] | null
  sex: string | null
  onPick: (service: Service) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase('pt-BR')
  const list = (services ?? []).filter(
    (item) =>
      item.status === 'active' &&
      fitsAudience(item.audience, sex) &&
      // A voucher only discounts a service of fixed price.
      item.priceType === 'fixed' &&
      (!needle || `${item.name} ${item.category}`.toLocaleLowerCase('pt-BR').includes(needle)),
  )
  return (
    <QuickModal isOpen onOpenChange={(open) => !open && onClose()} title="Qual serviço é grátis?">
      <SearchInput
        className="biz-search"
        ariaLabel="Buscar serviço"
        placeholder="Buscar serviço"
        value={query}
        onChange={setQuery}
      />
      {services === null ? (
        <p className="apt-hint">Carregando serviços…</p>
      ) : (
        <ul className="bk-list bk-services vch-services" aria-label="Serviços">
          {list.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => onPick(item)}>
                <span className="bk-icon">
                  <Gift size={18} aria-hidden />
                </span>
                <strong>{item.name}</strong>
                <span className="bk-service-meta">
                  <small>
                    <Clock size={13} aria-hidden /> {durationText(item.durationMinutes)}
                  </small>
                  <small>
                    {item.priceType === 'quote' ? 'Sob consulta' : money(item.priceCents)}
                  </small>
                </span>
              </button>
            </li>
          ))}
          {!list.length ? (
            <li className="bk-empty">
              <Search size={16} aria-hidden /> Nenhum serviço encontrado.
            </li>
          ) : null}
        </ul>
      )}
    </QuickModal>
  )
}

const voucherStatus = { available: 'Disponível', expired: 'Vencido', used: 'Usado' }
const issuedDay = (at: string) =>
  new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
const issuedTime = (at: string) =>
  new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export function VoucherModal({
  api,
  initialClient,
  onClose,
}: {
  api: ClinicApi
  initialClient: ClientChoice | null
  onClose: () => void
}) {
  const [client, setClient] = useState(initialClient)
  const [vouchers, setVouchers] = useState<ClientVoucher[]>([])
  // Comes with the vouchers; until then the service list waits.
  const [clientSex, setClientSex] = useState<string | null | undefined>(undefined)
  const [type, setType] = useState<ClientVoucher['discount_type']>('percent')
  const [amount, setAmount] = useState('')
  const [service, setService] = useState<Service | null>(null)
  const [picking, setPicking] = useState(false)
  const [services, setServices] = useState<Service[] | null>(null)
  const [showMissing, setShowMissing] = useState(false)
  const [expiresOn, setExpiresOn] = useState('')
  const [note, setNote] = useState('')
  const [submitId, setSubmitId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [issued, setIssued] = useState(false)
  const path = client ? `clients/${client.id}/vouchers` : ''
  const value = type === 'service' ? 100 : type === 'percent' ? Number(amount) : parseMoney(amount)
  const missingValue =
    type === 'service'
      ? !service
      : !(
          value != null &&
          Number.isInteger(value) &&
          value > 0 &&
          value <= (type === 'percent' ? 100 : 100000000)
        )
  const missingDate = !(expiresOn >= localDate(new Date()))
  const canSubmit = !missingValue && !missingDate

  useEffect(() => {
    if (!picking || services) return
    let active = true
    void api
      .get<{ services: Service[] }>('catalog')
      .then((result) => active && setServices(result.services))
      .catch(() => active && setServices([]))
    return () => {
      active = false
    }
  }, [api, picking, services])

  useEffect(() => {
    if (!path) return
    let active = true
    void api
      .get<{ vouchers: ClientVoucher[]; clientSex?: string | null }>(path)
      .then((result) => {
        if (!active) return
        setVouchers(result.vouchers)
        setClientSex(result.clientSex ?? null)
      })
      .catch(() => active && setLoadError('Não foi possível carregar os vouchers.'))
    return () => {
      active = false
    }
  }, [api, path])

  function resetNotice() {
    setSubmitId(crypto.randomUUID())
    setError('')
    setIssued(false)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSubmit) return setShowMissing(true)
    if (!path || busy || value == null || issued) return
    setBusy(true)
    setError('')
    try {
      const result = await api.post<{ id: string }>(path, {
        id: submitId,
        type,
        value,
        expiresOn,
        ...(type === 'service' && service ? { serviceId: service.id } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      const voucher: ClientVoucher = {
        id: result.id,
        discount_type: type,
        discount_value: value,
        expires_on: expiresOn,
        status: 'available',
        created_at: new Date().toISOString(),
        service_id: service?.id ?? null,
        service_name: service?.name ?? null,
      }
      setVouchers((current) => [voucher, ...current.filter((item) => item.id !== voucher.id)])
      setIssued(true)
      // Sent by the server, between 8h and 20h (Brasília).
      const hour = Number(
        new Intl.DateTimeFormat('pt-BR', {
          hour: '2-digit',
          hourCycle: 'h23',
          timeZone: 'America/Sao_Paulo',
        }).format(new Date()),
      )
      if (!client?.contact_phone)
        toast.warning('Voucher emitido, mas a cliente está sem telefone', {
          description: 'Complete o cadastro para ela receber pelo WhatsApp.',
        })
      else
        toast.success('Voucher emitido', {
          description:
            hour >= 8 && hour < 20
              ? 'Já vai pelo WhatsApp e aparece na área da cliente.'
              : 'Vai pelo WhatsApp a partir das 8h e já aparece na área da cliente.',
        })
    } catch {
      const message =
        type === 'service'
          ? 'Não foi possível emitir. Confira se o serviço atende o sexo da cliente e a validade.'
          : 'Não foi possível emitir. Confira se a cliente está ativa e a validade vai de hoje até dois anos.'
      setError(message)
      toast.danger(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Vouchers"
      size="md"
    >
      {client ? (
        <>
          <div className="bk-step">
            <strong>{client.display_name}</strong>
            {!initialClient ? (
              <Button
                variant="ghost"
                size="sm"
                isDisabled={busy}
                onPress={() => {
                  setClient(null)
                  setVouchers([])
                  setClientSex(undefined)
                  setService(null)
                  setLoadError('')
                  resetNotice()
                }}
              >
                Escolher outra cliente
              </Button>
            ) : null}
          </div>
          <form className="bk-step" onSubmit={(event) => void submit(event)}>
            <SelectField
              label="Tipo de voucher"
              value={type}
              isDisabled={busy}
              options={[
                { id: 'percent', label: 'Porcentagem' },
                { id: 'fixed', label: 'Valor em reais' },
                { id: 'service', label: 'Serviço grátis' },
              ]}
              onChange={(next) => {
                setType(next === 'fixed' ? 'fixed' : next === 'service' ? 'service' : 'percent')
                setAmount('')
                resetNotice()
                if (next === 'service' && !service) setPicking(true)
              }}
            />
            {type === 'service' ? (
              <div className="vch-service">
                <span className="lx-field-label">Serviço</span>
                <button
                  type="button"
                  className={`vch-service-pick${showMissing && !service ? ' is-missing' : ''}`}
                  disabled={busy}
                  onClick={() => setPicking(true)}
                >
                  <Gift size={18} aria-hidden />
                  {service ? (
                    <span>
                      <strong>{service.name}</strong>
                      <small>
                        {durationText(service.durationMinutes)} · {money(service.priceCents)}
                      </small>
                    </span>
                  ) : (
                    <span>Escolher serviço</span>
                  )}
                </button>
                {showMissing && !service ? (
                  <p className="lx-missing">Escolha qual serviço o voucher paga.</p>
                ) : null}
              </div>
            ) : type === 'fixed' ? (
              <MoneyField
                label="Valor do desconto"
                value={amount}
                isDisabled={busy}
                error={showMissing && missingValue ? 'Informe o valor do desconto.' : undefined}
                onChange={(next) => {
                  setAmount(next)
                  resetNotice()
                }}
              />
            ) : (
              <TextInputField
                label="Desconto"
                inputMode="numeric"
                maxLength={3}
                placeholder="10"
                suffix="%"
                value={amount}
                isDisabled={busy}
                error={showMissing && missingValue ? 'Informe de 1% a 100%.' : undefined}
                onChange={(next) => {
                  // Mask: only digits, 1 to 100.
                  const digits = next.replace(/\D/g, '').replace(/^0+/, '').slice(0, 3)
                  setAmount(digits && Number(digits) > 100 ? '100' : digits)
                  resetNotice()
                }}
              />
            )}
            <DateInputField
              label="Válido até"
              min={localDate(new Date())}
              value={expiresOn}
              isDisabled={busy}
              error={showMissing && missingDate ? 'Escolha até quando vale.' : undefined}
              onChange={(next) => {
                setExpiresOn(next)
                resetNotice()
              }}
            />
            <TextAreaField
              label="Observação que vai na mensagem (opcional)"
              rows={2}
              maxLength={200}
              value={note}
              isDisabled={busy}
              onChange={(next) => {
                setNote(next)
                resetNotice()
              }}
            />
            <p className="apt-hint">
              {type === 'service'
                ? 'O atendimento desse serviço sai sem custo. Selecione o voucher ao criar o agendamento.'
                : 'Vale para um atendimento de preço fixo. Selecione o voucher ao criar o agendamento.'}
            </p>
            <Button type="submit" isDisabled={busy || issued}>
              <TicketPercent size={16} aria-hidden /> {busy ? 'Emitindo…' : 'Emitir voucher'}
            </Button>
          </form>
          {vouchers.length ? (
            <details className="vch-list">
              <summary>
                <TicketPercent size={18} aria-hidden />
                <strong>Vouchers emitidos</strong>
                <span className="vch-count">{vouchers.length}</span>
                <ChevronDown size={18} aria-hidden className="vch-chevron" />
              </summary>
              <ul>
                {vouchers.map((item) => (
                  <li className={`vch-row is-${item.status}`} key={item.id}>
                    <time className="lx-neon">
                      {item.created_at ? (
                        <>
                          <small>{issuedDay(item.created_at)}</small>
                          {issuedTime(item.created_at)}
                        </>
                      ) : (
                        '—'
                      )}
                    </time>
                    <span className="vch-copy">
                      <strong>
                        {voucherDiscount(item)}
                        {item.discount_type === 'service' ? '' : ' de desconto'}
                      </strong>
                      <span>Válido até {dateBr(item.expires_on)}</span>
                    </span>
                    <span className="vch-status">{voucherStatus[item.status]}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : (
        <ClientPicker api={api} onPick={setClient} />
      )}
      {picking ? (
        <ServicePickerModal
          services={clientSex === undefined && !loadError ? null : services}
          sex={clientSex ?? null}
          onClose={() => setPicking(false)}
          onPick={(item) => {
            setService(item)
            setPicking(false)
            resetNotice()
          }}
        />
      ) : null}
      {error || loadError ? (
        <p className="apt-error" role="alert">
          {error || loadError}
        </p>
      ) : null}
    </QuickModal>
  )
}
