'use client'

import { ArrowRight, CalendarClock, CircleAlert, Eye, HandCoins, RotateCcw } from 'lucide-react'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import {
  isSpecialService,
  normalizeLegacyDepositScope,
} from '@/components/onboarding/deposit-policy'
import { ruleChoices, type Payload, type Service } from '@/components/onboarding/model'
import { money } from '../business/format'
import { formatPixKey, type PixKeyType } from '@/lib/pix-key'
import { AnamnesisSettings } from './anamnesis-settings'
import { useClinicApi, useClinicResource, type ClinicApi } from './clinic-api'
import { LoadError, SaveBar, SettingsCard, SettingsSkeleton, type SaveState } from './settings-kit'

type Rules = Required<
  Pick<
    Payload['preferences'],
    | 'bookingNoticeHours'
    | 'bookingWindowDays'
    | 'clientInstructions'
    | 'lateChangeRetentionPercent'
    | 'noShowRetentionPercent'
    | 'depositScope'
    | 'depositPercent'
    | 'depositThresholdCents'
  >
> & {
  cancellationHours: number
  specialCancellationHours: number
  reschedulingHours: number | null
}
type Pix = { keyType: PixKeyType | null; key: string; holderName: string; holdMinutes: number }
export type RulesResponse = {
  rules: Rules | null
  services: Service[]
  acceptInApp: boolean
  onlineReady?: boolean
  pix?: Pix
  /** Aceitar presentes (ADR-049) and whether they are paid in the app. */
  gifts?: boolean
  giftsApp?: boolean
  packagePaymentMode?: Payload['preferences']['packagePaymentMode']
}

/** The deposit helpers of the onboarding work on a Payload; only the rules fields are filled. */
export function toPayload(name: string, data: RulesResponse, rules: Rules): Payload {
  return normalizeLegacyDepositScope({
    name,
    ownerName: '',
    email: '',
    phone: '',
    clinic: {
      foundedYear: '',
      whatsapp: '',
      instagram: '',
      facebook: '',
      website: '',
      taxId: '',
      defaultAudience: 'all',
      addressLine: '',
      addressNumber: '',
      addressDistrict: '',
      addressNote: '',
      city: '',
      state: '',
      postalCode: '',
    },
    occupations: [],
    services: data.services,
    teamMode: 'solo',
    professionals: [],
    businessHours: [],
    professionalSchedules: [],
    preferences: { ...rules, acceptInApp: data.acceptInApp, packagePaymentMode: 'clinic_only' },
  } as Payload)
}

export function toBody(payload: Payload, pix: Pix) {
  const p = payload.preferences
  return {
    bookingNoticeHours: p.bookingNoticeHours ?? 1,
    bookingWindowDays: p.bookingWindowDays ?? 30,
    cancellationHours: p.cancellationHours,
    specialCancellationHours: p.specialCancellationHours,
    reschedulingHours: p.reschedulingHours ?? null,
    clientInstructions: (p.clientInstructions ?? '').trim(),
    lateChangeRetentionPercent: p.lateChangeRetentionPercent ?? 0,
    noShowRetentionPercent: p.noShowRetentionPercent ?? 0,
    depositScope: p.depositScope ?? 'none',
    depositPercent: p.depositPercent ?? 20,
    depositThresholdCents: p.depositThresholdCents ?? 30000,
    services: payload.services.map((service) => ({
      id: service.id,
      depositRequired: service.depositRequired === true,
      depositMode: service.depositMode ?? 'inherit',
      depositPercent: service.depositMode === 'percent' ? (service.depositPercent ?? null) : null,
      depositCents: service.depositMode === 'fixed' ? (service.depositCents ?? null) : null,
      lateChangeRetentionPercent: service.lateChangeRetentionPercent ?? null,
      noShowRetentionPercent: service.noShowRetentionPercent ?? null,
    })),
    pix: {
      keyType: pix.key.trim() ? pix.keyType : null,
      key: pix.key.trim(),
      holderName: pix.holderName.trim(),
      holdMinutes: 60,
    },
  }
}

const hoursLabel = (hours: number) =>
  hours === 0 ? 'Na hora' : hours < 24 || hours % 24 ? `${hours} h` : `${hours / 24} d`
/** What this service charges as a deposit, in cents. Null when the percent is not usable. */
function sinalCents(service: Service, clinicPercent: number) {
  if (service.depositMode === 'fixed' && service.depositCents != null && service.depositCents > 0)
    return Math.min(service.priceCents, service.depositCents)
  const percent = service.depositMode === 'percent' ? (service.depositPercent ?? 0) : clinicPercent
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) return null
  return Math.min(service.priceCents, Math.max(1, Math.round((service.priceCents * percent) / 100)))
}

/** One choice among a few values, as glass chips. The current value is kept even if unusual. */
function Chips<T extends number | string | null>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const list = options.some((option) => option.value === value)
    ? options
    : [...options, { value, label: typeof value === 'number' ? String(value) : 'Atual' }]
  return (
    <div className="team-choice rules-chips" role="radiogroup" aria-label={label}>
      {list.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A rule as a short sentence on the left and its value on the right. */
function Line({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="rules-line">
      <div className="rules-line-copy">
        <strong>{title}</strong>
        {hint ? <small>{hint}</small> : null}
      </div>
      {children}
    </div>
  )
}

export function RulesSettings({
  clinicId,
  clinicName,
  paymentsHref,
}: {
  clinicId: string
  clinicName: string
  /** Receipts page: deposit and absences are configured there, as in the onboarding. */
  paymentsHref?: string
}) {
  const api = useClinicApi(clinicId)
  const resource = useClinicResource<RulesResponse>(api, 'booking-rules')
  const data = resource.data
  if (resource.error && !data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (!data) return <SettingsSkeleton cards={3} />
  if (!data.rules)
    return (
      <SettingsCard
        icon={<CircleAlert size={20} />}
        title="Conclua o cadastro para editar as regras"
        description="As regras são criadas na etapa Regras do cadastro inicial."
      >
        <p className="settings-muted">Assim que o cadastro for concluído, você ajusta tudo aqui.</p>
      </SettingsCard>
    )
  return (
    <RulesEditor
      api={api}
      clinicName={clinicName}
      initial={toPayload(clinicName, data, data.rules)}
      paymentsHref={paymentsHref}
      onlineReady={data.onlineReady ?? data.acceptInApp}
      initialPix={
        data.pix
          ? { ...data.pix, key: formatPixKey(data.pix.keyType, data.pix.key) }
          : { keyType: null, key: '', holderName: '', holdMinutes: 60 }
      }
    />
  )
}

function RulesEditor({
  api,
  clinicName,
  initial,
  initialPix,
  paymentsHref,
  onlineReady,
}: {
  api: ClinicApi
  clinicName: string
  initial: Payload
  initialPix: Pix
  paymentsHref?: string
  onlineReady: boolean
}) {
  const [payload, setPayload] = useState<Payload>(initial)
  const [saved, setSaved] = useState(initial)
  const [state, setState] = useState<SaveState>({ status: 'idle' })

  const p = payload.preferences
  const dirty =
    JSON.stringify(toBody(payload, initialPix)) !== JSON.stringify(toBody(saved, initialPix))
  const depositOn = (p.depositScope ?? 'none') !== 'none'
  const percent = p.depositPercent ?? 30
  const example = payload.services.find(
    (service) => service.priceType === 'fixed' && service.depositRequired,
  )
  const hasSpecial = payload.services.some(isSpecialService)
  const validPercent = Number.isInteger(percent) && percent >= 1 && percent <= 100
  const estimate = (service: Service) => sinalCents(service, percent)
  const change = (next: Payload) => {
    setPayload(next)
    if (state.status !== 'saving') setState({ status: 'idle' })
  }
  const prefs = (patch: Partial<Payload['preferences']>) =>
    change({ ...payload, preferences: { ...p, ...patch } })

  async function save() {
    setState({ status: 'saving' })
    try {
      // The deposit and Pix key go back as they were: they are edited in Recebimentos.
      await api.put('booking-rules', toBody(payload, initialPix))
      setSaved(payload)
      setState({ status: 'saved', message: 'Pronto! Suas regras foram atualizadas.' })
    } catch {
      setState({ status: 'error', message: 'Não foi possível salvar. Tente de novo em instantes.' })
    }
  }

  const summary = [
    p.bookingNoticeHours
      ? `Agenda com pelo menos ${hoursLabel(p.bookingNoticeHours)} de antecedência, até ${p.bookingWindowDays ?? 30} dias à frente.`
      : `Agenda até ${p.bookingWindowDays ?? 30} dias à frente.`,
    `Cancela ou remarca pelo app até ${hoursLabel(p.cancellationHours)} antes${
      p.reschedulingHours != null && p.reschedulingHours !== p.cancellationHours
        ? ` (remarcar: até ${hoursLabel(p.reschedulingHours)} antes)`
        : ''
    }.`,
    !depositOn
      ? 'A reserva segue sem sinal.'
      : example && validPercent
        ? `${example.name}: ${onlineReady && (estimate(example) ?? 0) < 50 ? 'sem opção de pagar só o sinal pelo app' : `sinal de ${money(estimate(example) ?? 0)} ${onlineReady ? 'pelo app' : `por Pix, com até 1 hora para confirmação`}`}.`
        : 'Defina o percentual e escolha os serviços para ver uma estimativa.',
  ].filter(Boolean) as string[]

  return (
    <div className="settings-stack rules-page">
      <div className="rules-layout">
        <div className="settings-stack">
          <SettingsCard
            icon={<CalendarClock size={20} />}
            title="Agendamento pelo site"
            description="Quando a cliente pode marcar sozinha."
          >
            <Line title="Antecedência mínima" hint="Evita marcações em cima da hora.">
              <Chips
                label="Antecedência mínima"
                value={p.bookingNoticeHours ?? 1}
                options={ruleChoices.notice.map((value) => ({
                  value,
                  label: hoursLabel(value),
                }))}
                onChange={(bookingNoticeHours) => prefs({ bookingNoticeHours })}
              />
            </Line>
            <Line title="Até quantos dias à frente" hint="A agenda abre só até essa data.">
              <Chips
                label="Até quantos dias à frente"
                value={p.bookingWindowDays ?? 30}
                options={ruleChoices.window.map((value) => ({ value, label: `${value} dias` }))}
                onChange={(bookingWindowDays) => prefs({ bookingWindowDays })}
              />
            </Line>
          </SettingsCard>

          <SettingsCard
            icon={<RotateCcw size={20} />}
            title="Cancelar e remarcar"
            description="Até quando a cliente muda o horário pelo app. Depois disso, fala com você."
          >
            <Line title="Cancelar até">
              <Chips
                label="Cancelar até"
                value={p.cancellationHours}
                options={ruleChoices.cancel.map((value) => ({
                  value,
                  label: `${hoursLabel(value)} antes`,
                }))}
                onChange={(cancellationHours) => prefs({ cancellationHours })}
              />
            </Line>
            <Line title="Remarcar até" hint="Pode ser o mesmo prazo de cancelar.">
              <Chips<number | null>
                label="Remarcar até"
                value={p.reschedulingHours ?? null}
                options={[
                  { value: null, label: 'Mesmo prazo' },
                  ...ruleChoices.reschedule.map((value) => ({
                    value,
                    label: `${hoursLabel(value)} antes`,
                  })),
                ]}
                onChange={(reschedulingHours) => prefs({ reschedulingHours })}
              />
            </Line>
            {hasSpecial ? (
              <Line
                title="Serviços especiais"
                hint="Com aparelho alugado ou material separado: prazo maior."
              >
                <Chips
                  label="Prazo dos serviços especiais"
                  value={p.specialCancellationHours}
                  options={ruleChoices.specialCancel.map((value) => ({
                    value,
                    label: `${hoursLabel(value)} antes`,
                  }))}
                  onChange={(specialCancellationHours) => prefs({ specialCancellationHours })}
                />
              </Line>
            ) : null}
          </SettingsCard>

          {paymentsHref ? (
            <SettingsCard
              icon={<HandCoins size={20} />}
              title="Sinal, faltas e recebimentos"
              description="Onde a cliente paga, o sinal e o que acontece se ela faltar são configurados em um só lugar, igual ao cadastro."
            >
              <Link className="settings-link-button" href={paymentsHref}>
                Abrir Recebimentos <ArrowRight size={16} aria-hidden />
              </Link>
            </SettingsCard>
          ) : null}
          <AnamnesisSettings api={api} clinicName={clinicName} />
        </div>

        <aside className="manager-panel rules-preview" aria-label="Como a cliente vê">
          <h3>
            <Eye size={18} aria-hidden /> Prévia das regras
          </h3>
          <ul>
            {summary.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {example && depositOn && (
            <small>O valor final usa o preço calculado no agendamento, incluindo promoções.</small>
          )}
        </aside>
      </div>

      <SaveBar
        dirty={dirty}
        state={state}
        onSave={() => void save()}
        onDiscard={() => {
          setPayload(saved)
          setState({ status: 'idle' })
        }}
        label="Salvar regras"
      />
    </div>
  )
}
