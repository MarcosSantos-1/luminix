'use client'

import { Button } from '@heroui/react'
import { Cake, Gift, Mail, MessageCircle, Search, Settings2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { SearchInput, TextInputField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import { Switch } from '@heroui/react'
import { dateBr, whatsapp } from './format'
import type { BirthdayAuto, MarketingData, Person } from './marketing-home'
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

/** Days from today to this year's birthday, negative when it already passed. Handles year edges. */
function offsetOf(today: string, month: number, day: number) {
  const base = Date.UTC(
    Number(today.slice(0, 4)),
    Number(today.slice(5, 7)) - 1,
    Number(today.slice(8, 10)),
  )
  const year = Number(today.slice(0, 4))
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

/** Clients to call: birthdays around today (3 days each way) and who stopped coming. */
export function Relationship({
  api,
  data,
  clinicName,
  siteUrl,
  canManage,
}: {
  api: ClinicApi
  data: MarketingData
  clinicName: string
  siteUrl: string
  canManage: boolean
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
  const [group, setGroup] = useState<'birthdays' | 'inactive'>(
    near.length || !data.inactive.length ? 'birthdays' : 'inactive',
  )
  const [full, setFull] = useState(false)
  const [auto, setAuto] = useState(false)
  const [settings, setSettings] = useState<BirthdayAuto>(data.birthdayAuto)

  const inactive = data.inactive
  const shownInactive = inactive.slice(0, 8)
  const mode = (person: Person) => ({
    birthday: {
      message: `Feliz aniversário, ${first(person.name)}! Todo o time do ${clinicName} deseja um dia lindo para você. 🎂`,
      subject: `Feliz aniversário, ${first(person.name)}!`,
    },
    inactive: {
      message: `Oi, ${first(person.name)}! Que saudade de você aqui no ${clinicName}. Que tal marcar um horário? ${siteUrl}`,
      subject: `Saudade de você, ${first(person.name)}`,
    },
  })

  return (
    <Panel
      className="mk-relationship"
      title="Clientes para chamar hoje"
      hint={
        group === 'birthdays'
          ? 'Aniversariantes de 3 dias atrás a 3 dias à frente. A mensagem já abre escrita.'
          : 'Quem não vem há 60 dias. A mensagem já abre escrita no seu WhatsApp.'
      }
      actions={
        canManage ? (
          <Button size="sm" variant="secondary" onPress={() => setAuto(true)}>
            <Settings2 size={15} aria-hidden /> Parabéns automático
            {settings.whatsapp || settings.email ? <em className="mk-on-dot">ligado</em> : null}
          </Button>
        ) : null
      }
    >
      <Chips
        label="Grupo de clientes"
        value={group}
        options={[
          { id: 'birthdays', label: `Aniversariantes perto de hoje (${near.length})` },
          { id: 'inactive', label: `Sumidas há 60 dias (${inactive.length})` },
        ]}
        onChange={setGroup}
      />

      {group === 'birthdays' ? (
        near.length ? (
          <ul className="mk-people is-wide">
            {near.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                meta={`${label(person.offset)} · ${String(person.day).padStart(2, '0')}/${String(person.month).padStart(2, '0')}`}
                badge={person.offset === 0 ? 'Hoje' : undefined}
                {...mode(person).birthday}
              />
            ))}
          </ul>
        ) : (
          <p className="mk-muted">
            Ninguém faz aniversário entre 3 dias atrás e 3 dias à frente. Só aparecem clientes com
            data de nascimento na ficha.
          </p>
        )
      ) : shownInactive.length ? (
        <ul className="mk-people is-wide">
          {shownInactive.map((person) => (
            <PersonRow
              key={person.id}
              person={person}
              meta={
                person.lastVisit
                  ? `Última visita em ${dateBr(person.lastVisit)}`
                  : 'Ainda não veio desde o cadastro'
              }
              {...mode(person).inactive}
            />
          ))}
        </ul>
      ) : (
        <p className="mk-muted">Todas vieram nos últimos 60 dias. Que ótimo!</p>
      )}

      <div className="mk-relationship-foot">
        {group === 'birthdays' ? (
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
            group === 'birthdays'
              ? `Aniversariantes de ${monthNames[Number(data.today.slice(5, 7)) - 1]}`
              : 'Clientes sumidas há 60 dias'
          }
          people={group === 'birthdays' ? thisMonth : inactive}
          birthdays={group === 'birthdays'}
          today={data.today}
          mode={mode}
          onClose={() => setFull(false)}
        />
      ) : null}
      {auto ? (
        <AutoModal
          api={api}
          value={settings}
          candidates={data.birthdays.filter((person) => person.optIn).length}
          total={data.birthdays.length}
          onClose={() => setAuto(false)}
          onSaved={(next) => {
            setSettings(next)
            setAuto(false)
          }}
        />
      ) : null}
    </Panel>
  )
}

function PersonRow({
  person,
  meta,
  badge,
  message,
  subject,
}: {
  person: Person
  meta: string
  badge?: string
  message: string
  subject: string
}) {
  const link = whatsapp(person.phone, message)
  const mail = person.email
    ? `mailto:${person.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
    : null
  return (
    <li>
      <span className="mk-avatar" aria-hidden>
        {first(person.name).charAt(0)}
      </span>
      <span className="mk-people-copy">
        <strong>
          {person.name}
          {badge ? <em className="mk-today">{badge}</em> : null}
        </strong>
        <small>{meta}</small>
      </span>
      <span className="mk-people-actions">
        {link ? (
          <a className="biz-whatsapp" href={link} target="_blank" rel="noopener noreferrer">
            <MessageCircle size={15} aria-hidden /> WhatsApp
          </a>
        ) : null}
        {mail ? (
          <a className="mk-mail" href={mail}>
            <Mail size={15} aria-hidden /> E-mail
          </a>
        ) : null}
        {!link && !mail ? <small className="mk-muted">Sem contato</small> : null}
      </span>
    </li>
  )
}

function FullList({
  title,
  people,
  birthdays,
  today,
  mode,
  onClose,
}: {
  title: string
  people: (Person & { month?: number; day?: number; lastVisit?: string | null })[]
  birthdays: boolean
  today: string
  mode: (person: Person) => {
    birthday: { message: string; subject: string }
    inactive: { message: string; subject: string }
  }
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
          <ul className="mk-people is-wide is-scroll">
            {rows.map((person) => {
              const offset =
                birthdays && person.month && person.day
                  ? offsetOf(today, person.month, person.day)
                  : null
              return (
                <PersonRow
                  key={person.id}
                  person={person}
                  meta={
                    birthdays
                      ? `Dia ${String(person.day).padStart(2, '0')}${offset !== null && Math.abs(offset) <= 3 ? ` · ${label(offset)}` : ''}`
                      : person.lastVisit
                        ? `Última visita em ${dateBr(person.lastVisit)}`
                        : 'Ainda não veio desde o cadastro'
                  }
                  badge={offset === 0 ? 'Hoje' : undefined}
                  {...(birthdays ? mode(person).birthday : mode(person).inactive)}
                />
              )
            })}
          </ul>
        ) : (
          <p className="mk-muted">Ninguém encontrada.</p>
        )}
      </div>
    </QuickModal>
  )
}

function AutoModal({
  api,
  value,
  candidates,
  total,
  onClose,
  onSaved,
}: {
  api: ClinicApi
  value: BirthdayAuto
  candidates: number
  total: number
  onClose: () => void
  onSaved: (value: BirthdayAuto) => void
}) {
  const [draft, setDraft] = useState(value)
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      await api.put('marketing/birthday', draft)
      showToast('Parabéns automático salvo.')
      onSaved(draft)
    } catch (reason) {
      showToast(
        reason instanceof ClinicApiError && reason.status === 403
          ? 'Seu acesso não permite alterar.'
          : 'Não foi possível salvar. Tente de novo.',
        'error',
      )
      setBusy(false)
    }
  }
  return (
    <QuickModal
      isOpen
      size="md"
      className="mk-modal"
      onOpenChange={(open) => !open && onClose()}
      title="Parabéns automático"
      subtitle="No dia do aniversário, às 8h, a cliente recebe a felicitação sozinha."
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            Cancelar
          </Button>
          <Button isDisabled={busy} onPress={() => void save()}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <div className="mk-form">
        {(
          [
            ['whatsapp', 'Mensagem no WhatsApp', MessageCircle],
            ['email', 'E-mail de felicitação', Mail],
          ] as const
        ).map(([key, text, Icon]) => (
          <Switch
            key={key}
            isSelected={draft[key]}
            onChange={(on) => setDraft({ ...draft, [key]: on })}
            aria-label={text}
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <span className="mk-switch-label">
                <Icon size={16} aria-hidden /> {text}
              </span>
            </Switch.Content>
          </Switch>
        ))}
        <TextInputField
          label="Presente de aniversário (opcional)"
          placeholder="Ex.: 10% de desconto no próximo atendimento"
          maxLength={120}
          value={draft.gift}
          onChange={(gift) => setDraft({ ...draft, gift })}
        />
        <p className="mk-muted">
          <Gift size={14} aria-hidden /> Só recebem as clientes que autorizaram mensagens na ficha
          {total ? ` (${candidates} de ${total} aniversariantes por perto)` : ''}. Cada uma recebe
          uma vez por ano, por canal.
        </p>
      </div>
    </QuickModal>
  )
}
