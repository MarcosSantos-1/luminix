import { Button, Card, Checkbox, Label, Switch } from '@heroui/react'
import {
  Banknote,
  CalendarCheck,
  Check,
  ChevronDown,
  ListChecks,
  Percent,
  Search,
  Star,
} from 'lucide-react'
import Image from 'next/image'
import { useRef, useState, type ReactNode } from 'react'
import type { Payload, Service } from './model'
import { catalogNameIsEvaluation, formatMoney, formatMoneyAmount } from './model'
import {
  BlurDialog,
  ChoiceCard,
  GlassField,
  GlassSelect,
  QuietButton,
  type FieldErrors,
} from './ui'
import { DepositPixExplainer } from './deposit-pix-explainer'
import { detectPixKeyType, formatPixKey, pixKeyLabels, type PixKeyType } from '@/lib/pix-key'
import {
  applyDepositRule,
  depositAmountCents,
  groupDepositRule,
  type DepositRule,
  isSpecialService,
  serviceNeedsDeposit,
  setServicesDeposit,
  withDepositEnabled,
} from './deposit-policy'
import { depositEquipment, equipmentPresentation } from './special-equipment'
import './deposit-settings.css'

function SwitchControl({
  isSelected,
  label,
  onChange,
}: {
  isSelected: boolean
  label: string
  onChange: (selected: boolean) => void
}) {
  return (
    <Switch className="ob2-deposit-switch" isSelected={isSelected} onChange={onChange}>
      <Switch.Content>
        <Label>{label}</Label>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  )
}

function TypeHeader({
  icon,
  title,
  detail,
  badge,
  action,
}: {
  icon: ReactNode
  title: string
  detail: string
  badge?: string
  action?: ReactNode
}) {
  return (
    <div className="ob2-booking-type-head">
      <span className="ob2-booking-type-icon" aria-hidden>
        {icon}
      </span>
      <div className="ob2-booking-type-copy">
        <h3>
          {title}
          {badge ? <span className="ob2-booking-type-badge">{badge}</span> : null}
        </h3>
        <p>{detail}</p>
      </div>
      {action ? <div className="ob2-booking-type-action">{action}</div> : null}
    </div>
  )
}

function DepositExample({ rule, services }: { rule: DepositRule; services: Service[] }) {
  const sample = services.find((service) => service.priceType === 'fixed' && service.priceCents > 0)
  const price = sample?.priceCents ?? 20000
  const deposit =
    rule.kind === 'fixed'
      ? rule.cents
        ? Math.min(price, rule.cents)
        : null
      : rule.percent == null
        ? null
        : Math.round((price * rule.percent) / 100)
  const share = deposit == null ? 0 : Math.round((deposit / price) * 100)
  return (
    <div className="ob2-deposit-example" aria-live="polite">
      <p className="ob2-deposit-example-title">
        Como fica para a cliente
        <span>
          {sample ? sample.name : 'Atendimento de exemplo'} · {formatMoney(price)}
        </span>
      </p>
      <div className="ob2-deposit-example-bar" aria-hidden>
        <b style={{ width: `${share}%` }} />
      </div>
      <div className="ob2-deposit-example-split">
        <div className="is-deposit">
          <small>Paga para reservar</small>
          <strong>{deposit == null ? '—' : formatMoney(deposit)}</strong>
        </div>
        <div>
          <small>Paga no dia</small>
          <strong>{deposit == null ? '—' : formatMoney(price - deposit)}</strong>
        </div>
      </div>
      <p className="ob2-deposit-example-foot">
        {deposit == null
          ? rule.kind === 'fixed'
            ? 'Digite o valor do sinal para ver a conta.'
            : 'Escolha a porcentagem para ver a conta.'
          : `O total continua ${formatMoney(price)}. O sinal não é taxa extra.`}
      </p>
    </div>
  )
}

/** "Sinal R$ 30,00 de R$ 100,00": what the client pays to book, next to the price. */
function DepositValue({ service, percent }: { service: Service; percent?: number }) {
  const amount = depositAmountCents(service, percent)
  const price =
    service.priceType !== 'quote' && service.priceCents > 0
      ? `${service.priceType === 'from' ? 'a partir de ' : ''}${formatMoney(service.priceCents)}`
      : ''
  return (
    <small className="ob2-deposit-service-price">
      {service.depositRequired && amount != null ? (
        <>
          <b>Sinal {formatMoney(amount)}</b> de {price}
        </>
      ) : service.depositRequired ? (
        'Sem preço fixo'
      ) : (
        price
      )}
    </small>
  )
}

const percentChoices = (current: number | null) =>
  [...new Set([10, 20, 25, 30, 50, ...(current == null ? [] : [current])])]
    .sort((a, b) => a - b)
    .map((value) => ({ id: String(value), label: `${value}% do preço do atendimento` }))

/** Percent or fixed amount for a group of services: two cards, then the one field it needs. */
function RuleFields({
  rule,
  onChange,
  field,
  error,
  percentLabel,
}: {
  rule: DepositRule
  onChange: (rule: DepositRule) => void
  field: string
  error?: string
  percentLabel: string
}) {
  return (
    <div className="ob2-deposit-rule">
      <div className="ob2-grid ob2-grid-payments">
        <ChoiceCard
          title="Porcentagem do preço"
          detail="Ex.: 30% de um serviço de R$ 200 = R$ 60"
          icon={<Percent size={22} />}
          selected={rule.kind === 'percent'}
          selection="single"
          onPress={() => onChange({ kind: 'percent', percent: rule.percent ?? 30, cents: null })}
        />
        <ChoiceCard
          title="Valor fixo"
          detail="O mesmo valor em reais, em todos"
          icon={<Banknote size={22} />}
          selected={rule.kind === 'fixed'}
          selection="single"
          onPress={() => onChange({ kind: 'fixed', percent: null, cents: rule.cents })}
        />
      </div>
      {rule.kind === 'percent' ? (
        <GlassSelect
          label={percentLabel}
          required
          field={field}
          icon={<Percent size={18} />}
          placeholder="Escolha uma porcentagem"
          value={rule.percent == null ? '' : String(rule.percent)}
          options={percentChoices(rule.percent)}
          error={error}
          onChange={(value) => onChange({ kind: 'percent', percent: Number(value), cents: null })}
        />
      ) : (
        <GlassField
          label="Valor do sinal"
          required
          field={field}
          icon={<Banknote size={18} />}
          inputMode="numeric"
          placeholder="0,00"
          value={rule.cents ? formatMoneyAmount(rule.cents) : ''}
          error={error}
          onChange={(value) => {
            // Cash-register typing: only digits count, as cents (3-0-0-0 → 30,00).
            const cents = Math.min(99999999, Number(value.replace(/\D/g, '')))
            onChange({ kind: 'fixed', percent: null, cents: cents || null })
          }}
        />
      )}
    </div>
  )
}

function SpecialEquipment({
  payload,
  setPayload,
  fieldErrors,
}: {
  payload: Payload
  setPayload: (payload: Payload) => void
  fieldErrors: FieldErrors
}) {
  const special = payload.services.filter(isSpecialService)
  const groups = depositEquipment(payload.services)
  const byId = new Map(payload.services.map((service) => [service.id, service]))
  const charged = special.filter((service) => service.depositRequired).length
  const rule = groupDepositRule(special, payload.preferences.depositPercent)
  return (
    <section className="ob2-booking-type is-special" aria-label="Reserva especial">
      <TypeHeader
        icon={<Star size={20} />}
        title="Reserva especial"
        badge={`${charged} de ${special.length} com sinal`}
        detail="Aparelho alugado ou material preparado. Recomendamos cobrar sinal, com prazo maior para cancelar."
      />
      <ul className="ob2-deposit-machines">
        {groups.map((group) => {
          const items = group.serviceIds
            .map((id) => byId.get(id))
            .filter((item): item is Service => Boolean(item))
          const on = items.length > 0 && items.every((item) => item.depositRequired)
          const some = !on && items.some((item) => item.depositRequired)
          return (
            <li
              key={group.name}
              className={on ? 'ob2-deposit-machine is-on' : 'ob2-deposit-machine'}
            >
              <div className="ob2-deposit-machine-main">
                <span className="ob2-deposit-machine-art">
                  <Image
                    src={equipmentPresentation(group.name).image}
                    alt=""
                    width={112}
                    height={112}
                    sizes="56px"
                  />
                </span>
                <div className="ob2-deposit-machine-copy">
                  <strong>{group.name}</strong>
                  <small>
                    {on ? 'Cobra sinal' : some ? 'Sinal em parte dos tratamentos' : 'Sem sinal'}
                  </small>
                </div>
                <SwitchControl
                  isSelected={on}
                  label={on ? 'Cobrar sinal' : 'Não cobrar'}
                  onChange={(selected) => {
                    const next = setServicesDeposit(payload, group.serviceIds, selected)
                    // Newly charged treatments take the rule the others already follow.
                    setPayload(selected ? applyDepositRule(next, group.serviceIds, rule) : next)
                  }}
                />
              </div>
              <details className="ob2-deposit-machine-services" open={items.length <= 6}>
                <summary>
                  {items.length} {items.length === 1 ? 'tratamento' : 'tratamentos'} com este
                  aparelho
                  <ChevronDown size={16} aria-hidden />
                </summary>
                <ul>
                  {items.map((item) => (
                    <li key={item.id}>
                      {item.depositRequired ? <Check size={14} aria-hidden /> : <i aria-hidden />}
                      <span>{item.name}</span>
                      <DepositValue service={item} percent={payload.preferences.depositPercent} />
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          )
        })}
      </ul>
      {charged > 0 ? (
        <>
          <p className="ob2-deposit-step">Quanto cobrar nos especiais?</p>
          <RuleFields
            rule={rule}
            field="depositSpecial"
            percentLabel="Porcentagem dos especiais"
            error={
              fieldErrors.depositFixed && rule.kind === 'fixed' && !rule.cents
                ? fieldErrors.depositFixed
                : undefined
            }
            onChange={(next) =>
              setPayload(
                applyDepositRule(
                  payload,
                  special.map((service) => service.id),
                  next,
                ),
              )
            }
          />
        </>
      ) : null}
    </section>
  )
}

/** The checklist of regular services when the space picks which ones ask for a deposit. */
function ServicePicker({
  payload,
  setPayload,
  regular,
  rule,
}: {
  payload: Payload
  setPayload: (payload: Payload) => void
  regular: Service[]
  rule: DepositRule
}) {
  const [search, setSearch] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const needle = search.trim().toLocaleLowerCase('pt-BR')
  const visible = regular
    .map((service, index) => ({ service, index }))
    .filter(({ service }) => service.name.toLocaleLowerCase('pt-BR').includes(needle))
    .sort(
      (a, b) =>
        Number(b.service.depositRequired === true) - Number(a.service.depositRequired === true) ||
        a.index - b.index,
    )
  return (
    <div className="ob2-deposit-picker" role="group" aria-label="Serviços com sinal">
      <GlassField
        label="Buscar serviço"
        icon={<Search size={16} />}
        value={search}
        placeholder="Nome do serviço"
        onChange={setSearch}
      />
      {visible.length === 0 ? (
        <p className="ob2-copy">Nenhum serviço com esse nome.</p>
      ) : (
        <div className="ob2-deposit-list" ref={listRef}>
          {visible.map(({ service }) => (
            <Checkbox
              key={service.id}
              className={
                service.depositRequired ? 'ob2-deposit-service is-picked' : 'ob2-deposit-service'
              }
              isSelected={service.depositRequired === true}
              onChange={(selected) => {
                const next = setServicesDeposit(payload, [service.id], selected)
                setPayload(selected ? applyDepositRule(next, [service.id], rule) : next)
                if (selected) listRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            >
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label>
                  <span className="ob2-deposit-service-name">{service.name}</span>
                </Label>
                <DepositValue service={service} percent={payload.preferences.depositPercent} />
              </Checkbox.Content>
            </Checkbox>
          ))}
        </div>
      )}
    </div>
  )
}

function FreeServices({ services }: { services: Service[] }) {
  const names = services.slice(0, 3).map((service) => service.name)
  return (
    <section className="ob2-booking-type is-free" aria-label="Reserva gratuita">
      <TypeHeader
        icon={<CalendarCheck size={20} />}
        title="Reserva gratuita"
        badge={`${services.length} ${services.length === 1 ? 'serviço' : 'serviços'}`}
        detail={
          services.length
            ? `${names.join(' · ')}${services.length > 3 ? ` e mais ${services.length - 3}` : ''}.`
            : 'Todos os serviços estão com sinal.'
        }
      />
      <ul className="ob2-booking-facts">
        <li>
          <Check size={16} aria-hidden /> A cliente reserva sem pagar nada antes.
        </li>
        <li>
          <Check size={16} aria-hidden /> Cancelar ou faltar não gera cobrança.
        </li>
        <li>
          <Check size={16} aria-hidden /> Ideal para unhas, sobrancelhas e atendimentos rápidos.
        </li>
      </ul>
    </section>
  )
}

/** The space's own Pix key: receives the deposit when payments are not taken in the app. */
export function PixFields({
  payload,
  setPayload,
  fieldErrors = {},
}: {
  payload: Payload
  setPayload: (payload: Payload) => void
  fieldErrors?: FieldErrors
}) {
  const preferences = payload.preferences
  const pix = preferences.pix ?? { keyType: null, key: '', holderName: '', holdMinutes: 60 }
  const [explain, setExplain] = useState(false)
  const [typeLocked, setTypeLocked] = useState(Boolean(preferences.pix?.keyType))
  const setPix = (patch: Partial<typeof pix>) =>
    setPayload({ ...payload, preferences: { ...preferences, pix: { ...pix, ...patch } } })
  return (
    <div className="ob2-pix" data-field="pix">
      <div className="ob2-pix-head">
        <strong>Chave Pix do espaço</strong>
        <QuietButton onPress={() => setExplain(true)}>Como funciona o sinal?</QuietButton>
      </div>
      <div className="ob2-pix-grid">
        <GlassSelect
          label="Tipo da chave"
          value={pix.keyType ?? ''}
          placeholder="Escolha"
          options={(Object.keys(pixKeyLabels) as PixKeyType[]).map((id) => ({
            id,
            label: pixKeyLabels[id],
          }))}
          onChange={(value) => {
            const type = value as PixKeyType
            setTypeLocked(true)
            setPix({ keyType: type, key: formatPixKey(type, pix.key) })
          }}
        />
        <GlassField
          label="Chave Pix"
          field="pixKey"
          value={formatPixKey(pix.keyType, pix.key)}
          placeholder="CPF, CNPJ, celular, e-mail ou aleatória"
          error={fieldErrors.pix}
          onChange={(raw) => {
            // The mask adds ( ) . / -: detect on the bare digits while typing.
            const bare = /[a-z@]/i.test(raw) ? raw : raw.replace(/[^\d+]/g, '')
            const type = typeLocked
              ? pix.keyType
              : (detectPixKeyType(bare) ?? (bare ? pix.keyType : null))
            setPix({ keyType: type, key: formatPixKey(type, raw) })
          }}
        />
        <GlassField
          label="Nome que aparece no Pix"
          value={pix.holderName}
          maxLength={60}
          placeholder="Opcional: usa o nome do espaço"
          onChange={(holderName) => setPix({ holderName })}
        />
      </div>
      {pix.key.trim() && pix.keyType ? (
        <p className="ob2-copy">Reconhecida como {pixKeyLabels[pix.keyType]}.</p>
      ) : null}
      <BlurDialog
        isOpen={explain}
        onOpenChange={setExplain}
        size="md"
        title="Como funciona o sinal por Pix"
        description="A cliente paga o sinal no Pix do seu espaço e você confirma."
        footer={
          <Button className="ob2-cta" fullWidth onPress={() => setExplain(false)}>
            Entendi
          </Button>
        }
      >
        <DepositPixExplainer holdLabel={'1 h'} />
      </BlurDialog>
    </div>
  )
}

const amountModes = (general: number | undefined) => [
  { id: 'inherit', label: general ? `A porcentagem geral (${general}%)` : 'A porcentagem geral' },
  { id: 'percent', label: 'Outra porcentagem' },
  { id: 'fixed', label: 'Valor fixo' },
]

/** Each charged service can keep the general percent or have its own percent or amount. */
export function DepositAmounts({
  payload,
  setPayload,
}: {
  payload: Payload
  setPayload: (payload: Payload) => void
}) {
  const charged = payload.services.filter((service) =>
    serviceNeedsDeposit(service, payload.preferences),
  )
  if (!charged.length) return null
  const update = (id: string, patch: Partial<Service>) =>
    setPayload({
      ...payload,
      services: payload.services.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    })
  return (
    <Card className="ob2-panel">
      <Card.Content className="ob2-form">
        <details className="ob2-deposit-amounts">
          <summary>
            Algum serviço com sinal diferente? Ajuste aqui
            <ChevronDown size={16} aria-hidden />
          </summary>
          <ul>
            {charged.map((service) => {
              const mode = service.depositMode ?? 'inherit'
              return (
                <li key={service.id}>
                  <strong>
                    {service.name}
                    {service.priceType !== 'quote' && service.priceCents > 0
                      ? ` · ${service.priceType === 'from' ? 'a partir de ' : ''}${formatMoney(service.priceCents)}`
                      : ''}
                  </strong>
                  <GlassSelect
                    label="Sinal deste serviço"
                    value={mode}
                    options={amountModes(payload.preferences.depositPercent)}
                    onChange={(value) =>
                      update(service.id, {
                        depositMode: value as Service['depositMode'],
                        depositPercent:
                          value === 'percent' ? (payload.preferences.depositPercent ?? 30) : null,
                        depositCents: null,
                      })
                    }
                  />
                  {mode === 'percent' ? (
                    <GlassField
                      label="Porcentagem"
                      inputMode="numeric"
                      maxLength={3}
                      value={String(service.depositPercent ?? '')}
                      onChange={(value) => {
                        const number = Math.min(100, Number(value.replace(/\D/g, '')))
                        update(service.id, { depositPercent: number || null })
                      }}
                    />
                  ) : null}
                  {mode === 'fixed' ? (
                    <GlassField
                      label="Valor do sinal (R$)"
                      inputMode="numeric"
                      value={service.depositCents ? formatMoneyAmount(service.depositCents) : ''}
                      placeholder="0,00"
                      onChange={(value) => {
                        // Cash-register typing: the digits are cents.
                        const cents = Math.min(99999999, Number(value.replace(/\D/g, '')))
                        update(service.id, { depositCents: cents || null })
                      }}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        </details>
      </Card.Content>
    </Card>
  )
}

type RegularChoice = 'all' | 'pick' | 'special'

export function DepositSettings({
  payload,
  setPayload,
  fieldErrors = {},
}: {
  payload: Payload
  setPayload: (payload: Payload) => void
  fieldErrors?: FieldErrors
}) {
  const preferences = payload.preferences
  const enabled = (preferences.depositScope ?? 'none') !== 'none'
  const special = payload.services.filter(isSpecialService)
  const regular = payload.services.filter((service) => !isSpecialService(service))
  const regularIds = regular.map((service) => service.id)
  const regularCharged = regular.filter((service) => service.depositRequired)
  const free = payload.services.filter((service) => !serviceNeedsDeposit(service, preferences))
  // The first-visit evaluation is how new clients arrive from the site: a deposit there scares
  // many of them off, so it is pointed out with a one-tap way back.
  const chargedEvaluations = payload.services.filter(
    (service) =>
      (service.evaluation === true || catalogNameIsEvaluation(service.name)) &&
      serviceNeedsDeposit(service, preferences),
  )
  // Kept here so "Escolher quais" with nothing marked yet, or a fixed amount before any service
  // is marked, does not jump back.
  const [choice, setChoice] = useState<RegularChoice>(() =>
    regular.length > 0 && regularCharged.length === regular.length
      ? 'all'
      : regularCharged.length === 0 && special.length > 0
        ? 'special'
        : 'pick',
  )
  const [rule, setRule] = useState<DepositRule>(() =>
    groupDepositRule(regular, preferences.depositPercent),
  )
  const showRegular = regular.length > 0 && (special.length === 0 || choice !== 'special')

  function changeChoice(next: RegularChoice) {
    setChoice(next)
    if (next === 'all')
      setPayload(applyDepositRule(setServicesDeposit(payload, regularIds, true), regularIds, rule))
    if (next === 'special') setPayload(setServicesDeposit(payload, regularIds, false))
  }

  function changeRule(next: DepositRule) {
    setRule(next)
    // A percent here is the space's general percent; a fixed amount goes to every regular service.
    const base =
      next.kind === 'percent' && next.percent != null
        ? { ...payload, preferences: { ...preferences, depositPercent: next.percent } }
        : payload
    setPayload(applyDepositRule(base, regularIds, next))
  }

  const ruleError =
    rule.kind === 'percent'
      ? fieldErrors.depositPercent
      : !rule.cents
        ? fieldErrors.depositFixed
        : undefined

  return (
    <Card className="ob2-panel">
      <Card.Content className="ob2-form">
        <div className="ob2-rules-heading">
          <Banknote size={22} aria-hidden />
          <h2>Sinal para reservar</h2>
        </div>
        <p className="ob2-copy">
          Sinal é uma parte do preço paga antes, para garantir o horário. Não é taxa extra: o valor
          é descontado do preço final.
        </p>
        <div className="ob2-grid ob2-grid-payments">
          <ChoiceCard
            title="Não, por enquanto"
            detail="Todas as reservas sem pagamento antecipado"
            icon={<Check size={22} />}
            selected={!enabled}
            selection="single"
            onPress={() => setPayload(withDepositEnabled(payload, false))}
          />
          <ChoiceCard
            title="Sim, quero sinal"
            detail="Você escolhe em quais serviços e quanto"
            icon={<Banknote size={22} />}
            selected={enabled}
            selection="single"
            onPress={() => {
              const next = withDepositEnabled(payload, true)
              setRule(groupDepositRule(regular, next.preferences.depositPercent))
              setPayload(next)
            }}
          />
        </div>
        {!enabled && special.length > 0 ? (
          <p className="ob2-rule-example">
            Você tem {special.length}{' '}
            {special.length === 1 ? 'serviço especial' : 'serviços especiais'} com aparelho ou
            material preparado. Para eles, recomendamos pedir sinal.
          </p>
        ) : null}
        {enabled ? (
          <>
            {regular.length > 0 ? (
              <div className="ob2-deposit-block" data-field="depositServices">
                <p className="ob2-deposit-step">
                  <span aria-hidden>1</span> Em quais serviços?
                </p>
                <div
                  className={
                    special.length > 0
                      ? 'ob2-grid ob2-grid-payments ob2-deposit-choices is-three'
                      : 'ob2-grid ob2-grid-payments ob2-deposit-choices'
                  }
                >
                  <ChoiceCard
                    title="Todos os serviços"
                    detail={`${regular.length} ${regular.length === 1 ? 'serviço' : 'serviços'}${special.length ? ' (fora os especiais)' : ''}`}
                    icon={<Check size={22} />}
                    selected={choice === 'all'}
                    selection="single"
                    onPress={() => changeChoice('all')}
                  />
                  <ChoiceCard
                    title="Escolher quais"
                    detail={
                      choice === 'pick' && regularCharged.length
                        ? `${regularCharged.length} ${regularCharged.length === 1 ? 'marcado' : 'marcados'}`
                        : 'Marque na lista'
                    }
                    icon={<ListChecks size={22} />}
                    selected={choice === 'pick'}
                    selection="single"
                    onPress={() => changeChoice('pick')}
                  />
                  {special.length > 0 ? (
                    <ChoiceCard
                      title="Só os especiais"
                      detail="Aparelho alugado ou material preparado"
                      icon={<Star size={22} />}
                      selected={choice === 'special'}
                      selection="single"
                      onPress={() => changeChoice('special')}
                    />
                  ) : null}
                </div>
                {chargedEvaluations.length ? (
                  <div className="ob2-deposit-warning" role="note">
                    <p>
                      <strong>Não recomendamos sinal na avaliação.</strong> Ela é a porta de entrada
                      de clientes novas que chegam pelo site: pedir pagamento antes de conhecer o
                      espaço faz muitas desistirem de agendar.
                    </p>
                    <QuietButton
                      onPress={() => {
                        if (choice === 'all') setChoice('pick')
                        setPayload(
                          setServicesDeposit(
                            payload,
                            chargedEvaluations.map((service) => service.id),
                            false,
                          ),
                        )
                      }}
                    >
                      Tirar o sinal da avaliação
                    </QuietButton>
                  </div>
                ) : null}
                {choice === 'pick' ? (
                  <ServicePicker
                    payload={payload}
                    setPayload={setPayload}
                    regular={regular}
                    rule={rule}
                  />
                ) : null}
              </div>
            ) : null}
            {showRegular ? (
              <div className="ob2-deposit-block">
                <p className="ob2-deposit-step">
                  <span aria-hidden>2</span> Quanto cobrar?
                </p>
                <RuleFields
                  rule={rule}
                  field={rule.kind === 'percent' ? 'depositPercent' : 'depositFixed'}
                  percentLabel="Quanto do preço será pago como sinal?"
                  error={ruleError}
                  onChange={changeRule}
                />
                <DepositExample rule={rule} services={regularCharged} />
              </div>
            ) : null}
            {special.length > 0 ? (
              <div className="ob2-booking-types">
                <SpecialEquipment
                  payload={payload}
                  setPayload={setPayload}
                  fieldErrors={fieldErrors}
                />
              </div>
            ) : null}
            {fieldErrors.depositServices ? (
              <p className="ob2-field-error" role="alert">
                {fieldErrors.depositServices}
              </p>
            ) : null}
            <div className="ob2-booking-types">
              <FreeServices services={free} />
            </div>
            <p className="ob2-copy">
              Pacotes de sessões não pedem sinal. Em Regras, você escolhe o que acontece com o sinal
              se a cliente cancelar em cima da hora ou faltar.
            </p>
          </>
        ) : null}
      </Card.Content>
    </Card>
  )
}
