'use client'

import { Button, Switch } from '@heroui/react'
import { BadgeCheck, Cake, CalendarClock, MessageCircle, Search, Ticket } from 'lucide-react'
import { useMemo, useState } from 'react'
import { MoneyField, SearchInput, TextAreaField, TextInputField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { VoucherModal } from '../clients/voucher-modal'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { Hint } from '../settings/settings-kit'
import type { Catalog } from './catalog-model'
import { dateBr, moneyInput, parseMoney, whatsapp } from './format'
import type {
  AutoVoucher,
  BirthdayAuto,
  MarketingData,
  Person,
  WinbackAuto,
} from './marketing-home'
import { ServicePicker } from './marketing-service-picker'
import { Chips, Panel } from './marketing-visuals'

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name
const dayMs = 86_400_000
const monthNames = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
const two = (value: number) => String(value).padStart(2, '0')

/** Days from today to this year's birthday, negative when it already passed. Handles year edges. */
function offsetOf(today: string, month: number, day: number) {
  const year = Number(today.slice(0, 4))
  const base = Date.UTC(year, Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)))
  const options = [year - 1, year, year + 1].map(
    (y) => (Date.UTC(y, month - 1, day) - base) / dayMs,
  )
  return options.sort((a, b) => Math.abs(a) - Math.abs(b))[0]!
}

const label = (offset: number) =>
  offset === 0
    ? 'Hoje'
    : offset === 1
      ? 'Amanhã'
      : offset === -1
        ? 'Ontem'
        : offset > 0
          ? `Em ${offset} dias`
          : `Há ${-offset} dias`

type Reason = 'birthday' | 'winback'
type Dated = Person & { month?: number; day?: number; lastVisit?: string | null }

/** What the card says about the message: left, is going to leave, or nothing. */
type Status = { kind: 'sent' | 'scheduled'; text: string } | null

function statusOf(data: MarketingData, person: Dated, reason: Reason): Status {
  const sent = data.sent.find(
    (item) => item.clientId === person.id && item.reason === reason && item.channel === 'whatsapp',
  )
  if (sent) {
    const when = new Date(sent.sentAt)
    return {
      kind: 'sent',
      text: `Mensagem enviada automaticamente em ${when.toLocaleDateString('pt-BR')} às ${when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
    }
  }
  const auto = reason === 'birthday' ? data.birthdayAuto : data.winbackAuto
  if (!auto.whatsapp || !data.whatsappAuto[reason] || !person.phone || !person.whatsappOk)
    return null
  if (reason === 'birthday') {
    const offset = offsetOf(data.today, person.month!, person.day!)
    if (offset < 0) return null
    return {
      kind: 'scheduled',
      text:
        offset === 0
          ? 'Mensagem automática agendada para hoje'
          : `Mensagem automática agendada para ${two(person.day!)}/${two(person.month!)} às 8h`,
    }
  }
  if (
    person.lastVisit &&
    (Date.parse(data.today) - Date.parse(person.lastVisit.slice(0, 10))) / dayMs <
      data.winbackAuto.days
  )
    return null
  return { kind: 'scheduled', text: 'Na fila da mensagem automática (até 15 por dia)' }
}

/** Clients to call: birthdays around today (3 days each way) and who stopped coming. */
export function Relationship({
  api,
  data,
  clinicName,
  siteUrl,
  canManage,
  onChanged,
}: {
  api: ClinicApi
  data: MarketingData
  clinicName: string
  siteUrl: string
  canManage: boolean
  onChanged: () => void
}) {
  const near = useMemo(
    () =>
      data.birthdays
        .map((person) => ({ ...person, offset: offsetOf(data.today, person.month, person.day) }))
        .filter((person) => Math.abs(person.offset) <= 3)
        .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset) || a.offset - b.offset),
    [data],
  )
  const thisMonth = data.birthdays.filter(
    (person) => person.month === Number(data.today.slice(5, 7)),
  )
  const [group, setGroup] = useState<Reason>(
    near.length || !data.inactive.length ? 'birthday' : 'winback',
  )
  const [full, setFull] = useState(false)
  const [auto, setAuto] = useState(false)
  const [voucherFor, setVoucherFor] = useState<Person | null>(null)

  const inactive = data.inactive
  const shownInactive = inactive.slice(0, 8)
  const message = (person: Person, reason: Reason) =>
    reason === 'birthday'
      ? `Feliz aniversário, ${first(person.name)}! Todo o time do ${clinicName} deseja um dia lindo para você. 🎂`
      : `Oi, ${first(person.name)}! Que saudade de você aqui no ${clinicName}. Que tal marcar um horário? ${siteUrl}`

  const row = (person: Dated) => {
    const offset =
      group === 'birthday' ? offsetOf(data.today, person.month!, person.day!) : undefined
    return (
      <PersonCard
        key={person.id}
        person={person}
        reason={group}
        today={data.today}
        offset={offset}
        status={statusOf(data, person, group)}
        voucher={data.vouchers.find((item) => item.clientId === person.id && item.reason === group)}
        message={message(person, group)}
        onVoucher={data.canIssueVouchers ? () => setVoucherFor(person) : undefined}
      />
    )
  }
  const enabled = group === 'birthday' ? data.birthdayAuto : data.winbackAuto
  const on = enabled.whatsapp || enabled.email

  return (
    <Panel
      className="mk-relationship"
      title="Clientes para chamar hoje"
      hint={
        group === 'birthday'
          ? 'Aniversariantes de 3 dias atrás a 3 dias à frente.'
          : 'Quem não vem há 60 dias.'
      }
      actions={
        canManage ? (
          <Button size="sm" variant="secondary" onPress={() => setAuto(true)}>
            <Ticket size={15} aria-hidden /> Voucher automático
            {on ? <em className="mk-on-dot">ligado</em> : null}
          </Button>
        ) : null
      }
    >
      <Chips
        label="Grupo de clientes"
        value={group}
        options={[
          { id: 'birthday', label: `🎂 Aniversariantes (${near.length})` },
          { id: 'winback', label: `💤 Sumidas há 60 dias (${inactive.length})` },
        ]}
        onChange={setGroup}
      />

      {group === 'birthday' ? (
        near.length ? (
          <ul className="mk-calls">{near.map(row)}</ul>
        ) : (
          <p className="mk-muted">
            Ninguém faz aniversário entre 3 dias atrás e 3 dias à frente. Só aparecem clientes com
            data de nascimento na ficha.
          </p>
        )
      ) : shownInactive.length ? (
        <ul className="mk-calls">{shownInactive.map(row)}</ul>
      ) : (
        <p className="mk-muted">Todas vieram nos últimos 60 dias. Que ótimo!</p>
      )}

      <div className="mk-relationship-foot">
        {group === 'birthday' ? (
          <Button size="sm" variant="secondary" onPress={() => setFull(true)}>
            <Cake size={15} aria-hidden /> Ver aniversariantes do mês ({thisMonth.length})
          </Button>
        ) : inactive.length > shownInactive.length ? (
          <Button size="sm" variant="secondary" onPress={() => setFull(true)}>
            <Search size={15} aria-hidden /> Ver as {inactive.length} sumidas
          </Button>
        ) : null}
      </div>

      {full ? (
        <FullList
          title={
            group === 'birthday'
              ? `Aniversariantes de ${monthNames[Number(data.today.slice(5, 7)) - 1]}`
              : 'Clientes sumidas há 60 dias'
          }
          people={group === 'birthday' ? thisMonth : inactive}
          row={row}
          onClose={() => setFull(false)}
        />
      ) : null}
      {voucherFor ? (
        <VoucherModal
          api={api}
          initialClient={{
            id: voucherFor.id,
            display_name: voucherFor.name,
            contact_phone: voucherFor.phone,
            marketing_opt_in: voucherFor.optIn,
          }}
          onClose={() => setVoucherFor(null)}
        />
      ) : null}
      {auto ? (
        <AutoModal
          api={api}
          reason={group}
          data={data}
          onClose={() => setAuto(false)}
          onSaved={() => {
            setAuto(false)
            onChanged()
          }}
        />
      ) : null}
    </Panel>
  )
}

function PersonCard({
  person,
  reason,
  today,
  offset,
  status,
  voucher,
  message,
  onVoucher,
}: {
  person: Dated
  reason: Reason
  today: string
  offset?: number
  status: Status
  voucher?: MarketingData['vouchers'][number]
  message: string
  onVoucher?: () => void
}) {
  // Already sent: the conversation opens empty, so nothing goes twice.
  const link = whatsapp(person.phone, status?.kind === 'sent' ? '' : message)
  const away = person.lastVisit
    ? Math.round((Date.parse(today) - Date.parse(person.lastVisit.slice(0, 10))) / dayMs)
    : null
  return (
    <li data-today={offset === 0 || undefined}>
      <span className="mk-calls-date">
        {reason === 'birthday' ? (
          <>
            <b>{two(person.day!)}</b>
            <small>{monthNames[person.month! - 1]!.slice(0, 3)}</small>
          </>
        ) : away !== null ? (
          <>
            <b>{away}</b>
            <small>dias</small>
          </>
        ) : (
          <>
            <b>—</b>
            <small>novo</small>
          </>
        )}
      </span>
      <span className="mk-calls-copy">
        <strong>{person.name}</strong>
        <span>
          {reason === 'birthday'
            ? offset !== undefined && Math.abs(offset) <= 3
              ? `Aniversário: ${label(offset).toLocaleLowerCase('pt-BR')}`
              : 'Aniversário neste mês'
            : person.lastVisit
              ? `Última visita em ${dateBr(person.lastVisit.slice(0, 10))}`
              : 'Ainda não veio desde o cadastro'}
        </span>
        {voucher ? (
          <em className="mk-calls-voucher">
            <Ticket size={12} aria-hidden />
            {voucher.used ? 'Voucher usado' : `Voucher até ${dateBr(voucher.expiresOn)}`}
          </em>
        ) : null}
      </span>
      <span className="mk-calls-actions">
        {status ? (
          <Hint label={status.text}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              className={`mk-calls-status is-${status.kind}`}
              aria-label={status.text}
            >
              {status.kind === 'sent' ? (
                <BadgeCheck size={20} aria-hidden />
              ) : (
                <CalendarClock size={19} aria-hidden />
              )}
            </Button>
          </Hint>
        ) : null}
        {onVoucher ? (
          <Button size="sm" variant="secondary" onPress={onVoucher}>
            <Ticket size={15} aria-hidden /> Voucher
          </Button>
        ) : null}
        {link ? (
          <a className="biz-whatsapp" href={link} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={15} aria-hidden /> WhatsApp
          </a>
        ) : (
          <small className="mk-muted">Sem telefone</small>
        )}
      </span>
    </li>
  )
}

function FullList({
  title,
  people,
  row,
  onClose,
}: {
  title: string
  people: Dated[]
  row: (person: Dated) => React.ReactNode
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase('pt-BR')
  const rows = people.filter(
    (person) => !needle || person.name.toLocaleLowerCase('pt-BR').includes(needle),
  )
  return (
    <QuickModal
      isOpen
      size="lg"
      className="mk-modal"
      onOpenChange={(open) => !open && onClose()}
      title={title}
      subtitle={`${people.length} ${people.length === 1 ? 'cliente' : 'clientes'}`}
    >
      <div className="mk-form">
        <SearchInput
          ariaLabel="Buscar cliente"
          placeholder="Buscar pelo nome"
          value={query}
          onChange={setQuery}
        />
        {rows.length ? (
          <ul className="mk-calls is-single">{rows.map(row)}</ul>
        ) : (
          <p className="mk-muted">Ninguém encontrada.</p>
        )}
      </div>
    </QuickModal>
  )
}

/** The automatic message of birthdays or of who is away, with the voucher that goes along. */
function AutoModal({
  api,
  reason,
  data,
  onClose,
  onSaved,
}: {
  api: ClinicApi
  reason: Reason
  data: MarketingData
  onClose: () => void
  onSaved: () => void
}) {
  const birthday = reason === 'birthday'
  const initial: BirthdayAuto | WinbackAuto = birthday ? data.birthdayAuto : data.winbackAuto
  const [whatsappOn, setWhatsapp] = useState(initial.whatsapp)
  const [email, setEmail] = useState(initial.email)
  const [note, setNote] = useState(initial.voucher?.note ?? '')
  const [days, setDays] = useState(String(data.winbackAuto.days))
  const [voucherOn, setVoucherOn] = useState(Boolean(initial.voucher))
  const [type, setType] = useState<AutoVoucher['type']>(initial.voucher?.type ?? 'percent')
  const [amount, setAmount] = useState(
    initial.voucher?.type === 'percent'
      ? String(initial.voucher.value)
      : initial.voucher?.type === 'fixed'
        ? moneyInput(initial.voucher.value)
        : '10',
  )
  const [serviceId, setServiceId] = useState(initial.voucher?.serviceId ?? '')
  const [validity, setValidity] = useState(String(initial.voucher?.days ?? 30))
  const [busy, setBusy] = useState(false)
  const catalog = useClinicResource<Catalog>(api, 'catalog')
  const value = type === 'percent' ? Number(amount) : type === 'fixed' ? parseMoney(amount) : 100
  const validVoucher =
    !voucherOn ||
    ((type === 'service'
      ? Boolean(serviceId)
      : Boolean(value) && value! > 0 && (type !== 'percent' || value! <= 100)) &&
      Number(validity) >= 1 &&
      Number(validity) <= 365)
  const validDays = birthday || (Number(days) >= 30 && Number(days) <= 365)
  const whatsappAvailable = data.whatsappAuto[reason]

  async function save() {
    setBusy(true)
    try {
      await api.put(`marketing/${birthday ? 'birthday' : 'winback'}`, {
        whatsapp: whatsappOn,
        email,
        ...(birthday ? { gift: '' } : { days: Number(days) }),
        // Without permission to give discounts, the saved voucher stays as it is.
        ...(data.canIssueVouchers
          ? {
              voucher: voucherOn
                ? {
                    type,
                    days: Number(validity),
                    note: note.trim(),
                    ...(type === 'service' ? { serviceId } : { value }),
                  }
                : null,
            }
          : {}),
      })
      showToast('Envio automático salvo.')
      onSaved()
    } catch (failure) {
      showToast(
        failure instanceof ClinicApiError && failure.status === 403
          ? 'Seu acesso não permite alterar.'
          : 'Não foi possível salvar. Tente de novo.',
        'error',
      )
      setBusy(false)
    }
  }

  const toggle = (text: string, on: boolean, set: (value: boolean) => void, off?: boolean) => (
    <Switch isSelected={on} onChange={set} isDisabled={off} aria-label={text}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <span className="mk-switch-label">{text}</span>
      </Switch.Content>
    </Switch>
  )

  return (
    <QuickModal
      isOpen
      size="md"
      className="mk-modal"
      onOpenChange={(open) => !open && onClose()}
      title={birthday ? 'Parabéns automático' : '"Sentimos sua falta" automático'}
      subtitle={
        birthday
          ? 'No dia do aniversário, a partir das 8h, a cliente recebe a felicitação sozinha.'
          : 'Quem sumiu recebe um convite para voltar, no máximo uma vez a cada 90 dias.'
      }
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            Cancelar
          </Button>
          <Button isDisabled={busy || !validVoucher || !validDays} onPress={() => void save()}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="mk-form">
        {toggle('Enviar pelo WhatsApp', whatsappOn, setWhatsapp)}
        {!whatsappAvailable ? (
          <p className="mk-notice">
            {birthday
              ? 'O WhatsApp automático ainda não está disponível para este espaço: nada sai por ele até um número ser conectado.'
              : 'No número da Luminix esta mensagem espera a aprovação do modelo pela Meta. O e-mail já funciona.'}
          </p>
        ) : null}
        {toggle('Enviar por e-mail', email, setEmail)}
        {!birthday ? (
          <TextInputField
            label="Considerar sumida depois de quantos dias"
            inputMode="numeric"
            maxLength={3}
            suffix="dias"
            value={days}
            error={validDays ? undefined : 'De 30 a 365 dias.'}
            onChange={(next) => setDays(next.replace(/\D/g, ''))}
          />
        ) : null}
        {data.canIssueVouchers ? (
          <>
            {toggle('Enviar um voucher também', voucherOn, setVoucherOn)}
            {voucherOn ? (
              <>
                <Chips
                  label="Tipo de voucher"
                  value={type}
                  options={[
                    { id: 'percent', label: 'Porcentagem' },
                    { id: 'fixed', label: 'Valor em reais' },
                    { id: 'service', label: 'Serviço grátis' },
                  ]}
                  onChange={(next) => {
                    setType(next)
                    setAmount(next === 'percent' ? '10' : '')
                  }}
                />
                {type === 'service' ? (
                  <ServicePicker
                    label="Qual serviço é grátis?"
                    services={(catalog.data?.services ?? []).filter(
                      (item) => item.status === 'active' && item.priceType === 'fixed',
                    )}
                    value={serviceId}
                    onChange={setServiceId}
                  />
                ) : type === 'fixed' ? (
                  <MoneyField label="Desconto em reais" value={amount} onChange={setAmount} />
                ) : (
                  <TextInputField
                    label="Desconto"
                    inputMode="numeric"
                    maxLength={3}
                    suffix="%"
                    value={amount}
                    onChange={(next) => setAmount(next.replace(/\D/g, ''))}
                  />
                )}
                <TextInputField
                  label="Vale por quantos dias"
                  inputMode="numeric"
                  maxLength={3}
                  suffix="dias"
                  value={validity}
                  onChange={(next) => setValidity(next.replace(/\D/g, ''))}
                />
                <TextAreaField
                  label="Observação que vai na mensagem do voucher (opcional)"
                  rows={2}
                  maxLength={200}
                  placeholder={
                    birthday
                      ? 'Ex.: vem comemorar com a gente!'
                      : 'Ex.: sentimos sua falta, volte logo!'
                  }
                  value={note}
                  onChange={setNote}
                />
                <p className="mk-muted">Vai numa mensagem separada, logo depois da primeira.</p>
                <p className="mk-muted">
                  O voucher é criado de verdade na ficha da cliente quando a mensagem sai, e aparece
                  para escolher ao marcar o atendimento.
                </p>
              </>
            ) : null}
          </>
        ) : (
          <p className="mk-muted">
            Dar voucher junto precisa de acesso ao financeiro. O que já estiver configurado continua
            valendo.
          </p>
        )}
        {voucherOn && !whatsappOn && !email ? (
          <p className="mk-notice">
            Ligue o WhatsApp ou o e-mail: o voucher sai junto da mensagem.
          </p>
        ) : null}
        <p className="mk-muted">
          Só recebem as clientes que autorizaram novidades (Marketing) na ficha.
        </p>
      </div>
    </QuickModal>
  )
}
