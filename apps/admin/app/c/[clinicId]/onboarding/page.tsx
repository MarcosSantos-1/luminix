'use client'

import { updateProfile } from 'firebase/auth'
import { Button, Spinner, toast } from '@heroui/react'
import { ArrowRight } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useSpaceTheme } from '@/components/space-theme'
import { spaceTheme } from '@/lib/space-theme'
import { AppStatus } from '@/components/app-status'
import { useClinic } from '@/components/clinic-workspace'
import { OnboardingShell } from '@/components/onboarding/shell'
import type { LogoStudioMode } from '@/components/onboarding/logo-studio'
import {
  ClinicStep,
  PaymentsStep,
  HoursStep,
  ScheduleStep,
  ServicesStep,
  TeamStep,
} from '@/components/onboarding/steps'
import { CatalogStep } from '@/components/onboarding/catalog-step'
import {
  defaultWeekSchedule,
  enforcePaymentPreferences,
  syncProfessionalSchedules,
  validateClinicAndProfessionalHours,
} from '@/components/onboarding/schedule-sync'
import { depositProblem, normalizeLegacyDepositScope } from '@/components/onboarding/deposit-policy'
import { hasDraftChanges } from '@/components/onboarding/review-persistence'
import { RulesStep, ReviewStep } from '@/components/onboarding/rules-review'
import { ShowcaseReady, defaultPublication } from '@/components/onboarding/showcase-ready'
import type { FieldErrors } from '@/components/onboarding/ui'
import { WelcomeStep } from '@/components/onboarding/welcome'
import { useStaff } from '@/components/staff-provider'
import { foundedYearProblem } from '@/lib/founded-year'
import { holidayDefaultsBody } from '@/lib/holidays'
import { isCompletePhone } from '@/lib/phone'
import { pixKeyProblem } from '@/lib/pix-key'
import { clearSignupPhone, peekSignupPhone } from '@/lib/signup-phone'
import { untitledClinicName } from '@/lib/staff-destination'
import { SpaceCopyEffect, SpaceKindProvider } from '@/lib/space-kind'
import { isValidBrazilianTaxId } from '@/lib/tax-id'
import {
  canonicalServiceName,
  catalogNameIsEvaluation,
  serviceIsIntimate,
  intimateAudiencesFor,
  isAudience,
  persistedStepKey,
  resumeStepIndex,
  stepInfo,
  uiFocusForStepKey,
  type Audience,
  type Draft,
  type Payload,
  type Professional,
  type Service,
} from '@/components/onboarding/model'
import './onboarding.css'
import './surface.css'

/** Stable: the Stripe panel reports through effects that depend on it. */
const ignoreStripeReady = () => {}

const stripeRequiredMessage =
  'Conclua o cadastro Stripe e aguarde a liberação de pagamentos e repasses, ou escolha “Receber fora do app” para continuar.'

function emptyPayload(name: string, email: string, ownerName: string): Payload {
  return {
    name,
    ownerName,
    email,
    phone: '',
    clinic: {
      foundedYear: '',
      whatsapp: '',
      instagram: '',
      facebook: '',
      website: '',
      taxId: '',
      taxIdKind: 'cnpj',
      defaultAudience: 'all',
      homeService: false,
      addressLine: '',
      addressNumber: '',
      addressDistrict: '',
      addressNote: '',
      city: '',
      state: '',
      postalCode: '',
    },
    occupations: [],
    services: [],
    teamMode: 'solo',
    professionals: [],
    businessHours: defaultWeekSchedule(),
    professionalSchedules: [],
    preferences: {
      bookingNoticeHours: 1,
      bookingWindowDays: 30,
      reschedulingHours: null,
      clientInstructions: '',
      cancellationHours: 4,
      specialCancellationHours: 24,
      // New spaces keep the deposit only when the client misses without warning.
      lateChangeRetentionPercent: 0,
      noShowRetentionPercent: 100,
      acceptInApp: false,
      packagePaymentMode: 'clinic_only',
    },
  }
}

function normalizeService(service: Service): Service {
  const name = canonicalServiceName(service.name)
  const sensitive = serviceIsIntimate({ name, sensitive: service.sensitive })
  return {
    ...service,
    id: service.id || crypto.randomUUID(),
    name,
    audience: isAudience(service.audience) ? service.audience : 'all',
    audienceChosen: service.audienceChosen === true || !sensitive,
    sensitive,
    // Drafts saved before the evaluation mark existed pick it up from the catalog.
    ...(service.evaluation || catalogNameIsEvaluation(name) ? { evaluation: true } : {}),
  }
}

function normalizeProfessional(person: Professional, services: Service[]): Professional {
  const serviceNames = person.serviceNames.map((name) => canonicalServiceName(name))
  const serviceByName = new Map(
    services.map((service) => [service.name.trim().toLocaleLowerCase('pt-BR'), service]),
  )
  const serviceIds =
    person.serviceIds?.filter((id) => services.some((service) => service.id === id)) ??
    serviceNames
      .map((name) => serviceByName.get(name.trim().toLocaleLowerCase('pt-BR'))?.id)
      .filter((id): id is string => Boolean(id))
  const serviceAudiences = Object.fromEntries(
    Object.entries(person.serviceAudiences ?? {})
      .map(([reference, audience]) => {
        const service =
          services.find((item) => item.id === reference) ??
          serviceByName.get(canonicalServiceName(reference).trim().toLocaleLowerCase('pt-BR'))
        return [service?.id ?? '', audience] as const
      })
      .filter(([reference]) => Boolean(reference))
      .filter((entry): entry is [string, Audience] => isAudience(entry[1])),
  )
  return {
    ...person,
    id: person.id || crypto.randomUUID(),
    gender: person.gender === 'male' ? 'male' : 'female',
    audience: isAudience(person.audience) ? person.audience : 'all',
    serviceNames,
    serviceIds,
    serviceAudiences: Object.keys(serviceAudiences).length > 0 ? serviceAudiences : undefined,
  }
}

function withRuleDefaults(
  saved: Partial<Payload['preferences']> | undefined,
  fallback: Payload['preferences'],
): Payload['preferences'] {
  const oldSuggestion =
    (saved?.bookingNoticeHours ?? 2) === 2 &&
    (saved?.bookingWindowDays ?? 60) === 60 &&
    (saved?.cancellationHours ?? 12) === 12 &&
    (saved?.specialCancellationHours ?? 24) === 24 &&
    (saved?.reschedulingHours ?? null) === null
  if (!oldSuggestion) return { ...fallback, ...(saved ?? {}) }
  return {
    ...fallback,
    ...(saved ?? {}),
    bookingNoticeHours: 1,
    bookingWindowDays: 30,
    cancellationHours: 4,
    specialCancellationHours: 24,
    reschedulingHours: null,
  }
}

function normalizePayload(value: Partial<Payload>, fallback: Payload): Payload {
  const services = (value.services ?? []).map((service) => normalizeService(service))
  const clinicAudience = value.clinic?.defaultAudience
  const merged = {
    ...fallback,
    ...value,
    clinic: {
      ...fallback.clinic,
      ...(value.clinic ?? {}),
      defaultAudience: isAudience(clinicAudience) ? clinicAudience : 'all',
      homeService: value.clinic?.homeService === true,
      noPhysicalAddress:
        value.clinic?.homeService === true && value.clinic?.noPhysicalAddress === true,
      defaultBreak:
        value.clinic?.defaultBreak &&
        /^\d{2}:\d{2}$/.test(value.clinic.defaultBreak.start) &&
        /^\d{2}:\d{2}$/.test(value.clinic.defaultBreak.end)
          ? {
              start: value.clinic.defaultBreak.start,
              end: value.clinic.defaultBreak.end,
            }
          : undefined,
    },
    preferences: withRuleDefaults(value.preferences, fallback.preferences),
    businessHours:
      value.businessHours?.length === 7
        ? value.businessHours.map((day) => ({ ...day, breaks: day.breaks ?? [] }))
        : fallback.businessHours,
    professionalSchedules: value.professionalSchedules ?? fallback.professionalSchedules,
    services,
    professionals: (value.professionals ?? fallback.professionals).map((person) =>
      normalizeProfessional(person, services),
    ),
  }
  const professionalByName = new Map(
    merged.professionals.map((person) => [person.name.trim().toLocaleLowerCase('pt-BR'), person]),
  )
  merged.professionalSchedules = (merged.professionalSchedules ?? []).map((schedule) => ({
    ...schedule,
    professionalId:
      schedule.professionalId ||
      professionalByName.get(schedule.name.trim().toLocaleLowerCase('pt-BR'))?.id ||
      '',
  }))
  return syncProfessionalSchedules(normalizeLegacyDepositScope(enforcePaymentPreferences(merged)))
}

function payloadForApi(value: Payload): Payload {
  const payload = normalizeLegacyDepositScope(value)
  const serviceNameById = new Map(payload.services.map((service) => [service.id, service.name]))
  const clinic = { ...payload.clinic }
  delete clinic.logoUrl
  return {
    ...payload,
    clinic,
    professionals: payload.professionals.map((person) => {
      const persisted = {
        ...person,
        serviceNames: person.serviceIds
          .map((id) => serviceNameById.get(id))
          .filter((name): name is string => Boolean(name)),
      }
      delete persisted.photoPreview
      delete persisted.photoUrl
      return persisted
    }),
  }
}

function teamPayload(payload: Payload, step: number): Payload {
  const enteringTeam = step === 3 && payload.teamMode === 'solo'
  const serviceNames = payload.services.map((service) => service.name).filter((name) => name.trim())
  const selectedIds = new Set(payload.services.map((service) => service.id))
  const serviceNameById = new Map(payload.services.map((service) => [service.id, service.name]))
  const sanitizedProfessionals = payload.professionals.map((person) => {
    const ids = person.serviceIds.filter((id) => selectedIds.has(id))
    const names = ids
      .map((id) => serviceNameById.get(id))
      .filter((name): name is string => Boolean(name))
    const serviceAudiences = Object.fromEntries(
      Object.entries(person.serviceAudiences ?? {}).filter(([id]) => ids.includes(id)),
    )
    return {
      ...person,
      serviceNames: names,
      serviceIds: ids,
      serviceAudiences: Object.keys(serviceAudiences).length > 0 ? serviceAudiences : undefined,
    }
  })
  if (step !== 4 && !enteringTeam) return { ...payload, professionals: sanitizedProfessionals }
  if (payload.teamMode === 'solo') {
    return syncProfessionalSchedules({
      ...payload,
      professionals: [
        {
          id: payload.professionals[0]?.id || crypto.randomUUID(),
          name: payload.ownerName.trim() || 'Você',
          role: 'Proprietária / profissional',
          gender: 'female',
          audience: payload.clinic.defaultAudience,
          serviceNames,
          serviceIds: payload.services.map((service) => service.id),
          serviceAudiences: intimateAudiencesFor(payload.services),
          photoAssetId: payload.professionals[0]?.photoAssetId,
          photoUrl: payload.professionals[0]?.photoUrl,
          photoPreview: payload.professionals[0]?.photoPreview,
        },
      ],
    })
  }
  return syncProfessionalSchedules({
    ...payload,
    professionals: sanitizedProfessionals
      .filter((person) => person.name.trim() && person.role.trim())
      .map((person) => {
        const ids = person.serviceIds.filter((id) => selectedIds.has(id))
        const names = ids
          .map((id) => serviceNameById.get(id))
          .filter((name): name is string => Boolean(name))
        const serviceAudiences = Object.fromEntries(
          Object.entries(person.serviceAudiences ?? {}).filter(([id]) => ids.includes(id)),
        )
        return {
          ...person,
          name: person.name.trim(),
          role: person.role.trim(),
          serviceNames: names,
          serviceIds: ids,
          serviceAudiences: Object.keys(serviceAudiences).length > 0 ? serviceAudiences : undefined,
        }
      }),
  })
}

function notifyError(message: string) {
  toast.danger(message, { timeout: 5000 })
}

export default function OnboardingPage() {
  const preview = useSearchParams().get('simular') === '1'
  return <OnboardingFlow key={String(preview)} preview={preview} />
}

function OnboardingFlow({ preview }: { preview: boolean }) {
  const { clinic, permissions } = useClinic()
  const { setTheme } = useSpaceTheme()
  const staff = useStaff()
  const router = useRouter()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [payload, setPayload] = useState<Payload | null>(null)
  const [editingFromReview, setEditingFromReview] = useState(false)
  const [step, setStep] = useState(0)
  const [availableThrough, setAvailableThrough] = useState(0)
  const hasPayload = payload !== null
  useEffect(() => {
    const heading = document.getElementById('onboarding-title')
    heading?.focus({ preventScroll: true })
    document.querySelector('.ob2-top')?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [step, hasPayload])

  const [stepError, setStepError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [stripeChecked, setStripeChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [completed, setCompleted] = useState(false)
  const canPublish = permissions.includes('settings:manage')
  const canOpenDashboard = permissions.includes('clinic:manage')
  const clinicPath = `/c/${encodeURIComponent(clinic.share_code || clinic.id)}`
  // The showcase is built from the previous steps and goes live on completion (no questions);
  // fine-tuning lives in Configurações → Site.
  const willPublish = canPublish
  const [uploadingMedia, setUploadingMedia] = useState(false)
  const [logoMode, setLogoMode] = useState<LogoStudioMode>(null)
  const [sendSiteLink, setSendSiteLink] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const user = staff.user
    if (
      !user ||
      (!preview && clinic.status === 'active') ||
      !permissions.includes('onboarding:manage')
    )
      return
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(`/api/clinics/${clinic.id}/onboarding`, {
          headers: { authorization: `Bearer ${await user.getIdToken()}` },
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
        })
        if (!response.ok) throw new Error()
        const data: { draft: Draft } = await response.json()
        if (data.draft.formatVersion !== 3) throw new Error()
        const fallback = emptyPayload(
          untitledClinicName(String(data.draft.payload.name || clinic.name))
            ? ''
            : String(data.draft.payload.name || clinic.name),
          data.draft.payload.email || user.email || '',
          data.draft.payload.ownerName || user.displayName || '',
        )
        const next = normalizePayload(data.draft.payload, fallback)
        if (untitledClinicName(next.name)) next.name = ''
        if (!next.ownerName.trim()) next.ownerName = user.displayName?.trim() || ''
        if (!next.email.trim()) next.email = user.email?.trim() || ''
        if (!next.clinic.taxIdKind) next.clinic.taxIdKind = 'cnpj'
        if (!preview && !next.phone) {
          const signupPhone = peekSignupPhone(user.uid)
          if (signupPhone) {
            next.phone = signupPhone
            if (!next.clinic.whatsapp) next.clinic.whatsapp = signupPhone
          }
        }
        if (controller.signal.aborted) return
        next.clinic.theme = spaceTheme(next.clinic.theme ?? clinic.theme)
        setPayload(next)
        setDraft({ ...data.draft, payload: next })
        setLoadError('')
        const stored = data.draft.step
        const focus = data.draft.payload.uiFocus
        const resumedStep = preview ? 0 : Math.max(0, resumeStepIndex(stored, focus))
        setStep(resumedStep)
        setAvailableThrough(resumedStep)
      } catch {
        if (!controller.signal.aborted)
          setLoadError('Não foi possível carregar seu cadastro. Tente novamente.')
      }
    })()
    return () => controller.abort()
  }, [
    staff.user,
    clinic.id,
    clinic.name,
    clinic.theme,
    staff.revision,
    permissions,
    retry,
    clinic.status,
    preview,
  ])

  useEffect(() => {
    if (payload) setTheme(spaceTheme(payload.clinic.theme))
  }, [payload, setTheme])

  function validateStep(targetStep: number): { message: string; fields: FieldErrors } {
    const fields: FieldErrors = {}
    if (!payload)
      return { message: 'Cadastro indisponível.', fields: { form: 'Cadastro indisponível.' } }
    if (targetStep === 1) {
      if (!payload.clinic.spaceKind)
        fields.spaceKind = 'Escolha se é Studio, Clínica, Salão, SPA ou Espaço.'
      if (!payload.name.trim()) fields.name = 'Informe o nome do seu espaço.'
      // Required: without it the public category is guessed from the services (and can be wrong).
      if (!payload.clinic.category) fields.category = 'Escolha a categoria do seu espaço.'
      const yearProblem = foundedYearProblem(payload.clinic.foundedYear)
      if (yearProblem) fields.foundedYear = yearProblem
      if (!payload.ownerName.trim())
        fields.ownerName = 'Informe o nome da pessoa responsável pela clínica.'
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email.trim()))
        fields.email = 'Informe um e-mail de contato válido.'
      if (!isCompletePhone(payload.phone))
        fields.phone = 'Informe o celular com DDD usado no cadastro.'
      const taxKind = payload.clinic.taxIdKind === 'cpf' ? 'cpf' : 'cnpj'
      const taxLabel = taxKind === 'cpf' ? 'CPF' : 'CNPJ'
      if (!payload.clinic.taxId.trim()) fields.taxId = `Informe o ${taxLabel}.`
      else if (!isValidBrazilianTaxId(taxKind, payload.clinic.taxId))
        fields.taxId = `O ${taxLabel} informado é inválido.`
    }
    if (targetStep === 2 && payload.services.length === 0)
      fields.services = 'Escolha pelo menos um serviço para abrir sua agenda.'
    if (targetStep === 3) {
      for (const service of payload.services) {
        if (!service.name.trim()) fields[`service-${service.id}`] = 'Informe o nome do serviço.'
        else if (service.durationMinutes < 1)
          fields[`service-${service.id}`] = 'Informe a duração do serviço.'
        else if (service.priceCents < 0)
          fields[`service-${service.id}`] = 'Revise o valor do serviço.'
      }
      if (Object.keys(fields).length > 0)
        fields.services = 'Revise nome, duração e valor dos serviços.'
    }
    if (
      targetStep === 4 &&
      payload.teamMode === 'team' &&
      payload.professionals.some((person) => person.commissionBps === 0)
    )
      fields.commission = 'Informe o percentual de comissão para continuar.'
    if (targetStep === 4 && payload.teamMode === 'solo') {
      for (const service of payload.services) {
        if (serviceIsIntimate(service) && service.audienceChosen !== true)
          fields[`audience-${service.id}`] = 'Escolha o público deste atendimento.'
      }
      if (Object.keys(fields).some((key) => key.startsWith('audience-')))
        fields.intimate = 'Escolha o público de cada atendimento íntimo para continuar.'
    }
    if (targetStep === 4 && payload.teamMode === 'team') {
      if (payload.professionals.length === 0)
        fields.team = 'Adicione ao menos uma profissional ou marque “somente eu”.'
      else if (
        payload.professionals.some(
          (person) =>
            !person.name.trim() ||
            !person.role.trim() ||
            (person.gender !== 'female' && person.gender !== 'male'),
        )
      )
        fields.team = 'Informe nome, função e sexo de cada profissional para continuar.'
    }
    if (stepInfo[targetStep]?.key === 'schedule') {
      const studio = !(payload.clinic.homeService && payload.clinic.noPhysicalAddress)
      const postal = payload.clinic.postalCode.replace(/\D/g, '')
      if (studio && postal.length !== 8)
        fields.postalCode = 'Informe o CEP completo, com 8 números.'
      if (studio && !payload.clinic.addressLine.trim())
        fields.addressLine = 'Informe a rua ou avenida.'
      if (studio && !payload.clinic.addressNumber.trim()) fields.addressNumber = 'Informe o número.'
      if (studio && !payload.clinic.addressDistrict.trim())
        fields.addressDistrict = 'Informe o bairro.'
      if (!payload.clinic.city.trim()) fields.city = 'Informe a cidade.'
      if (!/^[A-Z]{2}$/.test(payload.clinic.state.trim()))
        fields.state = 'Use a sigla do estado com duas letras (ex.: SP).'
    }
    if (stepInfo[targetStep]?.key === 'hours') {
      const hours = validateClinicAndProfessionalHours(payload)
      if (hours) fields.hours = hours
    }
    if (
      stepInfo[targetStep]?.key === 'rules' &&
      !payload.preferences.acceptInApp &&
      payload.preferences.packagePaymentMode !== 'clinic_only'
    )
      fields.rules = 'Com recebimento fora do app, pacotes ficam somente na clínica.'
    if (
      stepInfo[targetStep]?.key === 'payments' &&
      payload.preferences.depositThresholdCents !== undefined &&
      (payload.preferences.depositThresholdCents < 1 ||
        payload.preferences.depositThresholdCents > 100000000)
    )
      fields.payments = 'Informe um limite válido para o sinal, entre R$ 0,01 e R$ 1.000.000.'
    if (stepInfo[targetStep]?.key === 'payments') {
      const deposit = depositProblem(payload)
      if (deposit) fields[deposit.field] = deposit.message
      // Sinal without payments in the app: the space's Pix receives it (ADR-037).
      const pix = payload.preferences.pix
      if (!payload.preferences.acceptInApp && pix?.key.trim()) {
        const typed = pixKeyProblem(pix.keyType, pix.key)
        if (typed) fields.pix = typed
      }
      if (
        (payload.preferences.depositScope ?? 'none') !== 'none' &&
        !payload.preferences.acceptInApp
      ) {
        const keyProblem = pix?.key.trim()
          ? pixKeyProblem(pix.keyType, pix.key)
          : 'Informe a chave Pix que vai receber o sinal.'
        if (keyProblem) fields.pix = keyProblem
      }
    }
    const message = Object.values(fields)[0] ?? ''
    return { message, fields }
  }

  function focusIssue(fields: FieldErrors) {
    const key = Object.keys(fields)[0]
    if (!key) return
    window.setTimeout(() => {
      const node = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(key)}"]`)
      if (!node) return
      node.scrollIntoView({ block: 'center', behavior: 'smooth' })
      const target = node.querySelector<HTMLElement>('input, textarea, button, select')
      target?.focus()
    }, 80)
  }

  function firstProblem(throughStep: number) {
    for (
      let candidate = 1;
      candidate <= Math.min(throughStep, stepInfo.length - 2);
      candidate += 1
    ) {
      const issue = validateStep(candidate)
      if (issue.message) return { step: candidate, ...issue }
    }
    return null
  }

  function showProblem(problem: { step: number; message: string; fields: FieldErrors }) {
    setStep(problem.step)
    setStepError(problem.message)
    setFieldErrors(problem.fields)
    notifyError(problem.message)
    focusIssue(problem.fields)
  }

  function navigateTo(targetStep: number) {
    const minimumStep = 0
    const lastAvailable = preview ? stepInfo.length - 1 : availableThrough
    if (busy || uploadingMedia || targetStep < minimumStep || targetStep > lastAvailable) return
    const problem = !preview && targetStep > step ? firstProblem(targetStep - 1) : null
    if (problem) {
      showProblem(problem)
      return
    }
    setStepError('')
    setFieldErrors({})
    setStep(targetStep)
  }

  async function save(nextStep: number) {
    const user = staff.user
    if (!user || !payload || !draft || busy || uploadingMedia) return
    const problem = !preview && nextStep > step ? firstProblem(step) : null
    if (problem) {
      showProblem(problem)
      return
    }
    const nextKey = stepInfo[nextStep].key
    let payloadToSave: Payload = syncProfessionalSchedules(teamPayload(payload, step))
    if (stepInfo[step]?.key === 'payments' || nextKey === 'rules') {
      payloadToSave = enforcePaymentPreferences(payloadToSave)
    }
    payloadToSave = {
      ...payloadToSave,
      uiFocus: uiFocusForStepKey(nextKey),
    }
    if (preview) {
      setPayload(payloadToSave)
      setStep(nextStep)
      if (nextKey === 'review') setEditingFromReview(false)
      setAvailableThrough((current) => Math.max(current, nextStep))
      setStepError('')
      setFieldErrors({})
      return
    }
    setBusy(true)
    try {
      const response = await fetch(`/api/clinics/${clinic.id}/onboarding`, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${await user.getIdToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          version: draft.version,
          step: persistedStepKey(stepInfo[nextStep].key),
          payload: payloadForApi(payloadToSave),
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        const detail =
          body?.error === 'Stripe onboarding incomplete'
            ? stripeRequiredMessage
            : body?.error === 'Stripe verification unavailable'
              ? 'Não foi possível confirmar a conta Stripe. Volte a Pagamentos para tentar novamente ou escolher receber fora do app.'
              : body?.error === 'Invalid onboarding data'
                ? 'Algum campo do cadastro não passou na validação. Revise contato, endereço e equipe.'
                : body?.error === 'Invalid draft'
                  ? 'O servidor ainda não reconhece esta etapa. Rode as migrations da API (pnpm db:migrate).'
                  : ''
        const message = body?.error?.startsWith('Stripe ')
          ? detail
          : response.status === 409
            ? 'Este cadastro mudou em outra aba. Recarregue para continuar.'
            : detail || 'Não foi possível salvar esta etapa.'
        if (body?.error?.startsWith('Stripe ')) {
          setStep(7)
        }
        setFieldErrors({})
        setStepError(message)
        notifyError(message)
        return
      }
      const data: { draft: Draft } = await response.json()
      setPayload(payloadToSave)
      setDraft(data.draft)
      setStep(nextStep)
      if (nextKey === 'review') setEditingFromReview(false)
      setAvailableThrough((current) => Math.max(current, nextStep))
      setStepError('')
      setFieldErrors({})
      if (isCompletePhone(payloadToSave.phone)) clearSignupPhone(user.uid)
    } catch {
      const message = 'Sem conexão para salvar. Seus campos continuam nesta tela.'
      setFieldErrors({})
      setStepError(message)
      notifyError(message)
    } finally {
      setBusy(false)
    }
  }

  async function complete() {
    const user = staff.user
    if (!user || !payload || !draft || busy || uploadingMedia) return
    if (preview) {
      router.replace(`${clinicPath}?boas-vindas=1`)
      return
    }
    const problem = firstProblem(stepInfo.length - 2)
    if (problem) {
      showProblem(problem)
      return
    }
    setBusy(true)
    try {
      // The review may have been reached through the sidebar after an edit.
      // Persist the exact reviewed payload before completing with its returned version.
      const reviewed = payloadForApi(syncProfessionalSchedules(teamPayload(payload, 4)))
      let completionVersion = draft.version
      if (hasDraftChanges(reviewed, draft.payload)) {
        const saved = await fetch(`/api/clinics/${clinic.id}/onboarding`, {
          method: 'PUT',
          headers: {
            authorization: `Bearer ${await user.getIdToken()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ version: draft.version, step: 'review', payload: reviewed }),
          cache: 'no-store',
          signal: AbortSignal.timeout(20_000),
        })
        if (!saved.ok) {
          const message =
            saved.status === 409
              ? 'Este cadastro mudou em outra aba. Recarregue antes de concluir.'
              : 'Não foi possível salvar seus últimos ajustes. Confira as etapas e tente novamente.'
          setFieldErrors({})
          setStepError(message)
          notifyError(message)
          return
        }
        const data: { draft: Draft } = await saved.json()
        completionVersion = data.draft.version
        setDraft(data.draft)
      }
      const response = await fetch(`/api/clinics/${clinic.id}/onboarding/complete`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await user.getIdToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          version: completionVersion,
          publication: willPublish ? defaultPublication(reviewed) : undefined,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        const message =
          body?.error === 'Stripe onboarding incomplete'
            ? stripeRequiredMessage
            : body?.error === 'Stripe verification unavailable'
              ? 'Não foi possível confirmar a Stripe. Volte a Pagamentos para tentar novamente ou escolher receber fora do app.'
              : response.status === 409
                ? 'O cadastro mudou. Recarregue e confira o resumo.'
                : 'Ainda há um dado inconsistente. Use “Editar” no resumo ou escolha a etapa na lateral.'
        setFieldErrors({})
        setStepError(message)
        notifyError(message)
        return
      }
      const done = (await response.json().catch(() => null)) as {
        inAppWaitingStripe?: boolean
      } | null
      // Her name in the onboarding is the one the panel greets, not the Google account's.
      const ownerName = payload?.ownerName.trim()
      if (ownerName && ownerName !== user.displayName?.trim())
        await updateProfile(user, { displayName: ownerName }).catch(() => undefined)
      // ADR-056: Stripe has not received the sign-up yet, so the space starts receiving outside
      // the app; Recebimentos turns it on once the form is sent.
      if (done?.inAppWaitingStripe)
        toast.info(
          'Seu espaço já está funcionando. Até terminar o cadastro na Stripe, as clientes pagam no espaço. Depois, ligue o pagamento pelo app em Financeiro → Recebimentos.',
          { timeout: 10000 },
        )
      // "Abre em feriados" (or not) becomes the default answer of each upcoming holiday in the
      // agenda; the agenda repeats this sync, so a failure here is not a blocker.
      if (payload) {
        const now = new Date()
        const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        await fetch(`/api/clinics/${clinic.id}/holiday-defaults`, {
          method: 'PUT',
          headers: {
            authorization: `Bearer ${await user.getIdToken()}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            holidayDefaultsBody(today, { state: payload.clinic.state, city: payload.clinic.city }),
          ),
          cache: 'no-store',
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null)
      }
      // Asked on the last card: the site link and a ready message, to her own WhatsApp.
      if (sendSiteLink && willPublish) {
        const sent = await fetch(`/api/clinics/${clinic.id}/whatsapp/site-link`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${await user.getIdToken()}`,
            'Content-Type': 'application/json',
          },
          body: '{}',
          cache: 'no-store',
          signal: AbortSignal.timeout(15_000),
        })
          .then(async (reply) =>
            reply.ok ? ((await reply.json()) as { status?: string }).status : null,
          )
          .catch(() => null)
        if (sent === 'accepted') toast.success('Enviamos o link do site no seu WhatsApp.')
        else toast.info('Não deu para enviar pelo WhatsApp. O link está em Configurações → Site.')
      }
      setCompleted(true)
      if (canOpenDashboard) router.replace(`${clinicPath}?boas-vindas=1`)
      staff.refresh()
    } catch {
      const message =
        'A resposta não chegou. Pode tentar novamente sem risco de duplicar a clínica.'
      setFieldErrors({})
      setStepError(message)
      notifyError(message)
    } finally {
      setBusy(false)
    }
  }

  if (!permissions.includes('onboarding:manage'))
    return (
      <AppStatus alert kind="forbidden">
        Você não tem acesso ao onboarding.
      </AppStatus>
    )
  if (completed && canOpenDashboard) return <AppStatus />
  if (completed || (!preview && clinic.status === 'active')) {
    return (
      <AppStatus
        action={
          <Button
            variant="secondary"
            onPress={() => router.push(canOpenDashboard ? clinicPath : '/c')}
          >
            {canOpenDashboard ? 'Ir para o painel' : 'Voltar aos meus espaços'}
          </Button>
        }
      >
        <strong>Onboarding concluído.</strong>
      </AppStatus>
    )
  }
  if (!payload || !draft)
    return loadError ? (
      <AppStatus
        alert
        action={
          <Button
            className="ob2-cta"
            onPress={() => {
              setLoadError('')
              setRetry((value) => value + 1)
            }}
          >
            Tentar novamente
          </Button>
        }
      >
        {loadError}
      </AppStatus>
    ) : (
      <AppStatus scene="onboarding" />
    )

  const ready = payload
  const previewBanner = preview ? (
    <aside className="ob2-preview-banner" aria-label="Simulação do onboarding">
      <div>
        <strong>Simulação do onboarding</strong>
        <p>Cópia do cadastro original. As alterações duram até você sair desta tela.</p>
      </div>
      <Link href={clinicPath}>Voltar ao painel</Link>
    </aside>
  ) : null
  if (step === 0)
    return (
      <WelcomeStep
        busy={busy}
        onStart={() => void save(1)}
        preview={preview}
        banner={previewBanner}
      />
    )

  const last = step === stepInfo.length - 1
  const locked = busy || uploadingMedia
  const stripePending = !preview && step === 7 && ready.preferences.acceptInApp && !stripeChecked
  // Stripe never holds the setup back (ADR-056): unfinished, the space opens receiving outside
  // the app and turns payments in the app on later, in Recebimentos.
  const footer: ReactNode = (
    <div className="w-full">
      <Button
        className="ob2-cta"
        fullWidth
        isDisabled={locked || stripePending}
        onPress={() => {
          if (last) return void complete()
          // Leaving "Espaço" without a logo: offer the photo or the icon first.
          if (step === 1 && !ready.clinic.logoUrl && !ready.clinic.logoAssetId) {
            if (!validateStep(1).message) return setLogoMode('missing')
          }
          void save(editingFromReview ? stepInfo.length - 1 : step + 1)
        }}
      >
        {uploadingMedia
          ? 'Enviando imagem…'
          : busy
            ? last
              ? 'Criando sua clínica…'
              : 'Salvando…'
            : last
              ? preview
                ? 'Simular conclusão'
                : willPublish
                  ? 'Concluir e publicar o site'
                  : 'Concluir cadastro'
              : editingFromReview
                ? preview
                  ? 'Voltar ao resumo'
                  : 'Salvar e voltar ao resumo'
                : 'Continuar'}
        {busy ? <Spinner size="sm" /> : <ArrowRight size={18} />}
      </Button>
    </div>
  )
  const updatePayload = (value: Payload) => {
    if (busy) return
    setStepError('')
    setFieldErrors({})
    setPayload(value)
  }
  const bannerError = Object.keys(fieldErrors).length > 0 ? '' : stepError
  const stepProps = {
    payload: ready,
    setPayload: updatePayload,
    error: bannerError,
    fieldErrors,
    footer,
  }

  return (
    <SpaceKindProvider kind={ready.clinic.spaceKind}>
      <SpaceCopyEffect kind={ready.clinic.spaceKind} />
      <OnboardingShell
        step={step}
        preview={preview}
        banner={previewBanner}
        availableThrough={availableThrough}
        busy={locked}
        onBack={() => navigateTo(step - 1)}
        onSelectStep={navigateTo}
        heading={
          payload.clinic.homeService && payload.clinic.noPhysicalAddress
            ? stepInfo[step]?.key === 'schedule'
              ? { title: 'Onde você atende?', text: 'Só a cidade basta.' }
              : stepInfo[step]?.key === 'hours'
                ? { title: 'Quando você atende?', text: '' }
                : undefined
            : undefined
        }
      >
        {step === 1 && (
          <ClinicStep
            {...stepProps}
            preview={preview}
            onUploadingChange={setUploadingMedia}
            logoMode={logoMode}
            onLogoModeChange={setLogoMode}
            onSkipLogo={() => {
              setLogoMode(null)
              void save(editingFromReview ? stepInfo.length - 1 : step + 1)
            }}
          />
        )}
        {step === 2 && <CatalogStep {...stepProps} />}
        {step === 3 && <ServicesStep {...stepProps} />}
        {step === 4 && (
          <TeamStep {...stepProps} preview={preview} onUploadingChange={setUploadingMedia} />
        )}
        {step === 5 && <ScheduleStep {...stepProps} />}
        {step === 6 && <HoursStep {...stepProps} />}
        <div className="ob2-vivid">
          {step === 7 && (
            <PaymentsStep
              clinicId={clinic.share_code || clinic.id}
              preview={preview}
              onReadyChange={ignoreStripeReady}
              onSettledChange={(settled) => {
                setStripeChecked(true)
                if (settled) {
                  setStepError((current) => (current === stripeRequiredMessage ? '' : current))
                  setFieldErrors((current) => {
                    if (!current.payments) return current
                    const next = { ...current }
                    delete next.payments
                    return next
                  })
                }
              }}
              {...stepProps}
            />
          )}
          {step === 8 && <RulesStep {...stepProps} />}
          {step === 9 && (
            <ReviewStep
              payload={ready}
              error={stepError}
              footer={footer}
              isDisabled={locked}
              publication={
                canPublish && (
                  <ShowcaseReady
                    sendLink={sendSiteLink}
                    onSendLinkChange={setSendSiteLink}
                    payload={ready}
                    code={clinic.share_code || clinic.id}
                    preview={preview}
                  />
                )
              }
              onEdit={(target) => {
                setEditingFromReview(true)
                navigateTo(target)
              }}
            />
          )}
        </div>
      </OnboardingShell>
    </SpaceKindProvider>
  )
}
