import type { SpaceTheme } from '@/lib/space-theme'
import type { SpaceKind } from '@/lib/space-kind'
import type { ClinicCategory } from '@/lib/clinic-category'
import type { PixKeyType } from '@/lib/pix-key'
import {
  ListChecks,
  MapPin,
  Building2,
  CalendarDays,
  Check,
  CreditCard,
  Scissors,
  Flower2,
  Users,
} from 'lucide-react'
import rawCatalog from '@/lib/service-catalog.json'

export type Audience = 'all' | 'women' | 'men'
export type CatalogItem = {
  categoria: string
  nome: string
  descricao: string
  duracao_minutos: number
  preco_sugerido_brl: number
  sensivel?: boolean
  tipo_preco?: Service['priceType']
  grupo?: string
  /** First-visit evaluation or consultation: highlighted in onboarding, kept off the panel list. */
  avaliacao?: boolean
}
const catalog = rawCatalog as CatalogItem[]

export type Service = {
  id: string
  category: string
  name: string
  description: string
  priceCents: number
  durationMinutes: number
  priceType: 'fixed' | 'from' | 'quote'
  bookingMode: 'instant' | 'request' | 'manual_release'
  audience: Audience
  /** Intimate services stay unanswered until the clinic picks Todos, Feminino or Masculino. */
  audienceChosen?: boolean
  sensitive: boolean
  /** Evaluation/consultation before a treatment (see CatalogItem.avaliacao). */
  evaluation?: boolean
  /** Also done at the client's home, when the space goes out (0098). */
  homeAvailable?: boolean
  resourceName: string
  depositRequired?: boolean
  /** inherit: clinic percent. percent / fixed: this service's own sinal. */
  depositMode?: 'inherit' | 'percent' | 'fixed'
  depositPercent?: number | null
  depositCents?: number | null
  cancellationHours: number | null
  lateChangeRetentionPercent?: number | null
  noShowRetentionPercent?: number | null
}
export type ProfessionalGender = 'female' | 'male'
export type Professional = {
  id: string
  name: string
  role: string
  gender: ProfessionalGender
  commissionBps?: number | null
  audience: Audience
  serviceNames: string[]
  serviceIds: string[]
  serviceAudiences?: Partial<Record<string, Audience>>
  photoPreview?: string
  photoAssetId?: string
  photoUrl?: string
  homeVisit?: boolean
}

export const professionalAvatarSrc: Record<ProfessionalGender, string> = {
  female: '/brand/onboarding/avatarF.webp',
  male: '/brand/onboarding/avatarM.webp',
}
/** The professional's photo, or the illustration for their gender (female when unknown). */
export function professionalAvatar(photo?: string | null, gender?: string | null) {
  return photo || professionalAvatarSrc[gender === 'male' ? 'male' : 'female']
}
export type DaySchedule = {
  weekday: number
  enabled: boolean
  start: string
  end: string
  breaks: { start: string; end: string }[]
  homeVisit?: boolean
  customBreak?: boolean
}
export type HolidayHours = {
  enabled: boolean
  start: string
  end: string
  breaks: { start: string; end: string }[]
  homeVisit?: boolean
  customBreak?: boolean
}
export type ProfessionalSchedule = {
  professionalId: string
  name: string
  days: DaySchedule[]
  holidayHours?: HolidayHours
  followsClinicHours?: boolean
}
export type Payload = {
  name: string
  ownerName: string
  email: string
  phone: string
  clinic: {
    theme?: SpaceTheme
    spaceKind?: SpaceKind
    /** Public category shown in the client area; empty follows the services. */
    category?: ClinicCategory
    foundedYear: string
    whatsapp: string
    instagram: string
    facebook: string
    website: string
    taxId: string
    taxIdKind?: 'cpf' | 'cnpj'
    defaultAudience: Audience
    homeService?: boolean
    /** Home-visit only: no studio to show; only city/state are asked. */
    noPhysicalAddress?: boolean
    /** Travel fee for a home visit, in cents; 0 is no fee. */
    homeFeeCents?: number
    defaultBreak?: { start: string; end: string }
    addressLine: string
    addressNumber: string
    addressDistrict: string
    addressNote: string
    city: string
    state: string
    postalCode: string
    logoAssetId?: string
    logoUrl?: string
    holidayHours?: HolidayHours
  }
  uiFocus?: 'address' | 'hours' | 'payments' | 'rules'
  occupations: string[]
  services: Service[]
  teamMode: 'solo' | 'team'
  professionals: Professional[]
  businessHours: DaySchedule[]
  professionalSchedules: ProfessionalSchedule[]
  preferences: {
    bookingNoticeHours?: number
    bookingWindowDays?: number
    reschedulingHours?: number | null
    clientInstructions?: string
    lateChangeRetentionPercent?: number
    noShowRetentionPercent?: number
    depositScope?: 'none' | 'all' | 'threshold' | 'special' | 'selected'
    depositPercent?: number
    depositThresholdCents?: number
    specialTreatmentsDismissed?: boolean
    cancellationHours: number
    specialCancellationHours: number
    acceptInApp: boolean
    packagePaymentMode: 'clinic_only' | 'in_app' | 'both'
    /** Sinal por Pix do espaço (ADR-037): only when payments are not taken in the app. */
    pix?: { keyType: PixKeyType | null; key: string; holderName: string; holdMinutes: number }
  }
}
export type Draft = {
  version: number
  formatVersion: number
  step: string
  status: string
  payload: Payload
}
const legacyServiceNames: Record<string, string> = {
  'Depilação com cera: virilha': 'Depilação com cera: virilha simples',
  'Depilação a laser: virilha': 'Depilação a laser: virilha simples',
}

const sensitiveCatalogNames = new Set(
  catalog.filter((item) => item.sensivel).map((item) => item.nome),
)

export function canonicalServiceName(name: string) {
  return legacyServiceNames[name] ?? name
}

export function isAudience(value: unknown): value is Audience {
  return value === 'all' || value === 'women' || value === 'men'
}

export function catalogItemIsSensitive(item: { sensivel?: boolean }) {
  return item.sensivel === true
}

export function catalogNameIsSensitive(name: string) {
  return sensitiveCatalogNames.has(canonicalServiceName(name))
}

export function serviceIsIntimate(service: { name: string; sensitive?: boolean }) {
  return service.sensitive === true || catalogNameIsSensitive(service.name)
}

export function applyClinicAudience(payload: Payload, next: Audience): Payload {
  const previous = isAudience(payload.clinic.defaultAudience)
    ? payload.clinic.defaultAudience
    : 'all'
  if (previous === next) return { ...payload, clinic: { ...payload.clinic, defaultAudience: next } }
  return {
    ...payload,
    clinic: { ...payload.clinic, defaultAudience: next },
    services: payload.services.map((service) =>
      service.audience === previous ? { ...service, audience: next } : service,
    ),
    professionals: payload.professionals.map((person) => ({
      ...person,
      audience: person.audience === previous ? next : person.audience,
      serviceAudiences: person.serviceAudiences
        ? Object.fromEntries(
            Object.entries(person.serviceAudiences).map(([name, audience]) => [
              name,
              audience === previous ? next : audience,
            ]),
          )
        : person.serviceAudiences,
    })),
  }
}

/**
 * No studio (0186): the address goes away and, unless unmarked later, every service and person
 * counts as a home visit (an unset mark follows this choice).
 */
export function withPhysicalSpace(payload: Payload, has: boolean): Payload {
  if (has) return { ...payload, clinic: { ...payload.clinic, noPhysicalAddress: false } }
  return {
    ...payload,
    clinic: {
      ...payload.clinic,
      noPhysicalAddress: true,
      postalCode: '',
      addressLine: '',
      addressNumber: '',
      addressDistrict: '',
      addressNote: '',
    },
    services: payload.services.map((service) => ({ ...service, homeAvailable: true })),
    professionals: payload.professionals.map((person) => ({ ...person, homeVisit: true })),
  }
}

/** Whether the service is also done at home, counting an unset mark when there is no studio. */
export function serviceAtHome(payload: Payload, service: Service) {
  return service.homeAvailable ?? payload.clinic.noPhysicalAddress === true
}

export function serviceFromCatalog(item: CatalogItem, audience: Audience): Service {
  return {
    id: crypto.randomUUID(),
    category: item.categoria,
    name: item.nome,
    description: item.descricao,
    durationMinutes: item.duracao_minutos,
    priceCents: Math.round(item.preco_sugerido_brl * 100),
    priceType: item.tipo_preco ?? (item.preco_sugerido_brl ? 'fixed' : 'quote'),
    bookingMode: 'instant',
    audience,
    audienceChosen: !catalogItemIsSensitive(item),
    sensitive: catalogItemIsSensitive(item),
    ...(item.avaliacao ? { evaluation: true } : {}),
    resourceName: '',
    cancellationHours: null,
  }
}

export function intimateAudiencesFor(services: Service[]): Record<string, Audience> {
  return Object.fromEntries(
    services
      .filter((service) => serviceIsIntimate(service) && service.id)
      .map((service) => [service.id, service.audience]),
  )
}

export function syncIntimateServiceAudiences(
  services: Service[],
  audience: Audience | undefined,
  current?: Partial<Record<string, Audience>>,
): Partial<Record<string, Audience>> | undefined {
  if (audience !== 'women' && audience !== 'men' && audience !== 'all') return current
  const next: Partial<Record<string, Audience>> = { ...current }
  for (const service of services) {
    if (serviceIsIntimate(service) && service.id) next[service.id] = audience
  }
  return next
}

export function effectiveServiceAudience(person: Professional, service: Service): Audience {
  const override = person.serviceAudiences?.[service.id]
  return isAudience(override) ? override : service.audience
}

export const stepInfo = [
  {
    key: 'contact',
    label: 'Início',
    title: 'Vamos preparar seu espaço?',
    text: 'Nome, e-mail e celular já vieram da sua conta.',
    icon: Flower2,
  },
  {
    key: 'clinic',
    label: 'Espaço',
    title: 'Como seu espaço se chama?',
    text: 'É o nome que suas clientes vão ver.',
    icon: Building2,
  },
  {
    key: 'catalog',
    label: 'Serviços',
    title: 'O que a clínica oferece?',
    text: 'Toque em uma área e marque o que você faz.',
    icon: Scissors,
  },
  {
    key: 'services',
    label: 'Detalhes',
    title: 'Confira valor e duração',
    text: 'Ajuste preço e duração do que precisar.',
    icon: Flower2,
  },
  {
    key: 'structure',
    label: 'Equipe',
    title: 'Quem atende?',
    text: 'Só você ou com equipe?',
    icon: Users,
  },
  {
    key: 'schedule',
    label: 'Endereço',
    title: 'Onde fica o seu espaço?',
    text: 'Comece pelo CEP.',
    icon: MapPin,
  },
  {
    key: 'hours',
    label: 'Horários',
    title: 'Quando a clínica abre?',
    text: '',
    icon: CalendarDays,
  },
  {
    key: 'payments',
    label: 'Pagamentos',
    title: 'Como você prefere receber?',
    text: 'Nada é cobrado agora.',
    icon: CreditCard,
  },
  {
    key: 'rules',
    label: 'Regras',
    title: 'Do seu jeito',
    text: 'Confira as sugestões e ajuste se quiser.',
    icon: ListChecks,
  },
  {
    key: 'review',
    label: 'Finalizar',
    title: 'Vamos conferir?',
    text: 'Confira o resumo. Toque em Editar para mudar.',
    icon: Check,
  },
] as const

export const dayNames: Record<number, string> = {
  0: 'Domingo',
  1: 'Segunda',
  2: 'Terça',
  3: 'Quarta',
  4: 'Quinta',
  5: 'Sexta',
  6: 'Sábado',
}

export const categories = [
  'Estética facial',
  'Estética corporal',
  'Depilação',
  'Massagem e Massoterapia',
  'Estética avançada',
  'Quiropraxia',
  'Cabelo',
  'Sobrancelhas',
  'Cílios',
  'Unhas',
  'Tatuagem',
  'Piercing',
] as const

const categoryArt: Record<string, string> = {
  'Estética facial': '/brand/services/facial-1.png',
  'Estética corporal': '/brand/services/corporal-2.png',
  Depilação: '/brand/services/depilacao-3.png',
  'Massagem e Massoterapia': '/brand/services/massagem-4.png',
  'Estética avançada': '/brand/services/estetica-avancada.png',
  Quiropraxia: '/brand/services/quiroplaxia-6.png',
  Cabelo: '/brand/services/cabeleleira-7.png',
  Sobrancelhas: '/brand/services/sobrancelhas-8.png',
  Cílios: '/brand/services/cilios-9.png',
  Unhas: '/brand/services/unhas-10.png',
  Tatuagem: '/brand/services/tatuagem-11.png',
  Piercing: '/brand/services/piercing-12.png',
}

export function categoryArtSrc(name: string) {
  return categoryArt[name] ?? ''
}

export function servicesInCategory(name: string) {
  return catalog.filter((item) => item.categoria === name)
}

/**
 * One first-visit evaluation for the whole space, whatever areas it works with. Offered in the
 * "Detalhes" step; the manager sets duration and price there or later in the panel.
 */
export const evaluationItem: CatalogItem = {
  categoria: 'Avaliação',
  nome: 'Avaliação',
  descricao: 'Primeira visita para conhecer a cliente, o objetivo e orientar o atendimento.',
  duracao_minutos: 30,
  preco_sugerido_brl: 0,
  tipo_preco: 'fixed',
  avaliacao: true,
}

// Drafts saved when each area had its own evaluation keep the mark.
const evaluationNames = new Set([
  evaluationItem.nome,
  'Avaliação facial',
  'Avaliação corporal',
  'Consulta para tatuagem',
  'Avaliação para piercing',
  'Avaliação quiroprática',
  'Avaliação em massoterapia',
  'Avaliação estética avançada',
])

export function catalogNameIsEvaluation(name: string) {
  return evaluationNames.has(name)
}

export function formatMoneyAmount(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function formatMoney(cents: number) {
  return `R$ ${formatMoneyAmount(cents)}`
}

export function parseMoneyInput(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return 0
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(trimmed)
      ? trimmed.replace(/\./g, '')
      : trimmed
  const amount = Number(normalized)
  if (!Number.isFinite(amount)) return 0
  return Math.max(0, Math.round(amount * 100))
}

// The same choices in the onboarding and in the panel: change them here only.
export const durationChoices = [15, 20, 30, 40, 45, 50, 60, 75, 90, 120, 150, 180, 240, 300]
export const ruleChoices = {
  notice: [0, 1, 2, 4, 8, 12, 24, 48],
  window: [7, 15, 30, 60, 90],
  cancel: [0, 2, 4, 8, 12, 24, 48],
  specialCancel: [12, 24, 48, 72],
  reschedule: [0, 2, 4, 8, 12, 24, 48],
}

export function formatDuration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return ''
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const hoursLabel = hours === 1 ? '1 hora' : `${hours} horas`
  if (rest === 0) return hoursLabel
  return `${hoursLabel} e ${rest} min`
}

export function persistedStepKey(key: string) {
  if (key === 'preferences') return 'payments'
  return key
}

export function resumeStepIndex(stored: string, focus?: Payload['uiFocus']) {
  if (stored === 'preferences') {
    if (focus === 'rules') return stepInfo.findIndex((item) => item.key === 'rules')
    return stepInfo.findIndex((item) => item.key === 'payments')
  }
  if (stored === 'payments') return stepInfo.findIndex((item) => item.key === 'payments')
  if (stored === 'rules') return stepInfo.findIndex((item) => item.key === 'rules')
  if (stored === 'hours') return stepInfo.findIndex((item) => item.key === 'hours')
  if (stored === 'schedule' && focus === 'hours')
    return stepInfo.findIndex((item) => item.key === 'hours')
  if (stored === 'schedule') return stepInfo.findIndex((item) => item.key === 'schedule')
  const index = stepInfo.findIndex((item) => item.key === stored)
  return index >= 0 ? index : stepInfo.findIndex((item) => item.key === 'clinic')
}

export function uiFocusForStepKey(
  key: (typeof stepInfo)[number]['key'],
): Payload['uiFocus'] | undefined {
  if (key === 'schedule') return 'address'
  if (key === 'hours') return 'hours'
  if (key === 'payments') return 'payments'
  if (key === 'rules') return 'rules'
  return undefined
}
