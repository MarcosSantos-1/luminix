import { useEffect } from 'react'
import { dateBr, money } from './format'

export type PriceType = 'fixed' | 'from' | 'quote'
export type BookingMode = 'instant' | 'request' | 'manual_release'
export type Audience = 'all' | 'women' | 'men'
export type HomeService = {
  enabled: boolean
  feeCents: number
  /** Weekdays (0 = Sunday) the space goes out. */
  days: number[]
  canManage: boolean
  /** No studio (0186): new services start as home visits. */
  homeOnly?: boolean
}
export type ServiceDeposit = {
  /** The service asks for a deposit to book. */
  required: boolean
  /** inherit: the space's percent; percent: its own; fixed: a value in reais. */
  mode: 'inherit' | 'percent' | 'fixed'
  percent: number | null
  cents: number | null
  /** Asked at booking right now (fixed price and the space can collect it). */
  active: boolean
  /** What the deposit comes to over the list price. */
  shareCents: number
}
export type Service = {
  deposit?: ServiceDeposit
  /** Also done at the client's home. */
  homeAvailable?: boolean
  id: string
  name: string
  category: string
  description: string
  priceCents: number
  priceType: PriceType
  durationMinutes: number
  bookingMode: BookingMode
  audience: Audience
  sensitive: boolean
  /** First-visit evaluation/consultation: bookable, but off the service list (it is for the site). */
  evaluation?: boolean
  status: 'active' | 'archived'
  professionals: number
  /** Who does it (active professionals). */
  professionalIds?: string[]
  bookings90d: number
  /** Days until the "hora da manutenção" WhatsApp to the client; null = off. */
  maintenanceDays?: number | null
  /** What the name suggests (unhas 21, depilação 30...). */
  suggestedMaintenanceDays?: number | null
  promotion: {
    id: string
    percent: number
    endsOn: string | null
    priceCents: number | null
  } | null
}
export type Promotion = {
  id: string
  name: string
  /** percent: one discount for every chosen service; custom: a price typed for each one. */
  kind: 'percent' | 'custom'
  percent: number
  /** Only for kind = custom: service id → promotional price in cents. */
  prices: Record<string, number>
  startsOn: string
  endsOn: string | null
  status: 'active' | 'paused' | 'archived'
  showOnSite: boolean
  serviceIds: string[]
}
export type TeamMember = {
  id: string
  name: string
  photoUrl: string | null
  /** Picks the illustration shown without a photo. */
  gender?: string
}
export type CatalogDeposit = {
  scope: string
  clinicPercent: number
  /** The space has a Pix key or payments in the app: only then a deposit can be charged. */
  canCollect: boolean
  online: boolean
}
export type Catalog = {
  deposit?: CatalogDeposit
  today: string
  canManage: boolean
  /** The active professionals, for "Quem faz". */
  team?: TeamMember[]
  services: Service[]
  homeService?: HomeService
  promotions: Promotion[]
}
export const bookingModes: { id: BookingMode; label: string; hint: string }[] = [
  { id: 'instant', label: 'Cliente marca direto', hint: 'O horário fica reservado na hora.' },
  {
    id: 'request',
    label: 'Cliente pede, você confirma',
    hint: 'O horário fica guardado até você aprovar na Agenda.',
  },
  {
    id: 'manual_release',
    label: 'Depende de aparelho ou sala',
    hint: 'Só abre nos dias cadastrados em Aparelhos alugados. Ligue o serviço lá.',
  },
]
export const priceTypes: { id: PriceType; label: string }[] = [
  { id: 'fixed', label: 'Valor fixo' },
  { id: 'from', label: 'A partir de' },
  { id: 'quote', label: 'Sob consulta' },
]
/** Promotional price of a service inside a promotion (null when it is not a real discount). */
export function promoPrice(promotion: Promotion, service: Service) {
  if (promotion.kind === 'custom') return promotion.prices[service.id] ?? null
  return Math.round((service.priceCents * (100 - promotion.percent)) / 100)
}

/**
 * Price list of a promotion, ready to paste on WhatsApp: title, period and one block per
 * category ("subtítulo") with "de R$ X por R$ Y". WhatsApp formatting: *bold*, _italic_, ~strike~.
 */
export function promotionText(promotion: Promotion, services: Service[]) {
  const chosen = services.filter((service) => promotion.serviceIds.includes(service.id))
  const lines = [`✨ *${(promotion.name.trim() || 'Promoção').toLocaleUpperCase('pt-BR')}* ✨`]
  if (promotion.endsOn)
    lines.push(`🗓️ _De ${dateBr(promotion.startsOn)} até ${dateBr(promotion.endsOn)}_`)
  else if (promotion.kind === 'percent') lines.push(`💖 _${promotion.percent}% de desconto_`)
  for (const category of [...new Set(chosen.map((service) => service.category))]) {
    lines.push('', `*${category.toLocaleUpperCase('pt-BR')}*`)
    for (const service of chosen.filter((item) => item.category === category)) {
      const price = promoPrice(promotion, service)
      lines.push(
        price == null
          ? `▫️ ${service.name}: ${money(service.priceCents)}`
          : `▫️ ${service.name}: de ~${money(service.priceCents)}~ por *${money(price)}*`,
      )
    }
  }
  lines.push('', '📲 Chama aqui para agendar!')
  return lines.join('\n')
}

/** Opens WhatsApp with the text ready, to pick who receives it. (api.whatsapp keeps the emojis.) */
export function shareOnWhatsApp(text: string) {
  window.open(
    `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`,
    '_blank',
    'noopener,noreferrer',
  )
}

/** The whole price table for WhatsApp, one title per category, with today's promotions. */
export function priceListText(
  services: Service[],
  packages: { name: string; sessions: number; priceCents: number }[] = [],
  clinicName = '',
) {
  const active = services.filter((service) => service.status === 'active')
  const lines = [
    `💖 *TABELA DE PREÇOS${clinicName ? ` · ${clinicName.toLocaleUpperCase('pt-BR')}` : ''}*`,
  ]
  for (const category of [...new Set(active.map((service) => service.category))].sort()) {
    lines.push('', `*${category.toLocaleUpperCase('pt-BR')}*`)
    for (const service of active.filter((item) => item.category === category)) {
      const promo = service.promotion?.priceCents
      lines.push(
        service.priceType !== 'quote' && promo != null
          ? `▫️ ${service.name}: ~${money(service.priceCents)}~ *${priceLabel(service, promo)}*`
          : `▫️ ${service.name}: ${priceLabel(service)}`,
      )
    }
  }
  if (packages.length) {
    lines.push('', '*PACOTES*')
    for (const item of packages)
      lines.push(`▫️ ${item.name}: ${item.sessions} sessões por *${money(item.priceCents)}*`)
  }
  lines.push('', '📲 Chama aqui para agendar!')
  return lines.join('\n')
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Editors replace the list on the same page: start them at the top, not where the list was. */
export function useScrollTop() {
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [])
}

export function promotionState(
  promotion: Pick<Promotion, 'status' | 'startsOn' | 'endsOn'>,
  today: string,
) {
  if (promotion.status === 'archived') return { label: 'Encerrada', tone: 'off' as const }
  if (promotion.status === 'paused') return { label: 'Pausada', tone: 'off' as const }
  if (promotion.endsOn && promotion.endsOn < today)
    return { label: 'Encerrada', tone: 'off' as const }
  if (promotion.startsOn > today) return { label: 'Agendada', tone: 'info' as const }
  return { label: 'Ativa', tone: 'on' as const }
}

export function priceLabel(
  service: Pick<Service, 'priceType' | 'priceCents'>,
  cents = service.priceCents,
) {
  if (service.priceType === 'quote') return 'Sob consulta'
  return `${service.priceType === 'from' ? 'A partir de ' : ''}${money(cents)}`
}

/** Whether the service attends this person; an unknown sex hides nothing. */
export function fitsAudience(audience?: string | null, sex?: string | null) {
  return !sex || !audience || audience === 'all' || (audience === 'women') === (sex === 'female')
}

/** Same groups as luminix.default_maintenance_days: the reminder a new service starts with. */
export function suggestedMaintenance(name: string): number | null {
  const n = name.toLowerCase()
  if (/lifting|permanente de c[ií]lio/.test(n)) return 45
  if (/unha|manicure|pedicure|esmalta|alongamento|fibra de vidro|blindagem|nail|gel/.test(n))
    return 21
  if (/c[ií]lio|lash|fio a fio|volume russo/.test(n)) return 21
  if (/sobrancelha|brow|henna/.test(n)) return 21
  if (/laser/.test(n)) return 30
  if (/depila|cera|virilha|bu[çc]o|axila|perna/.test(n)) return 30
  if (/barba/.test(n)) return 15
  if (/progressiva|alisamento|selagem|botox capilar|relaxamento/.test(n)) return 90
  if (/mecha|luzes|balayage|iluminad|platinad/.test(n)) return 90
  if (/colora[çc][ãa]o|tintura|raiz|retoque|tonaliza/.test(n)) return 30
  if (/corte|degrad|fade/.test(n)) return 45
  if (/limpeza de pele/.test(n)) return 30
  return null
}

/** The opening line of the reminder (copy of the API one, for the example on screen). */
export function maintenanceLine(service: string): string {
  const n = service.toLowerCase()
  if (/lifting|permanente de c[ií]lio/.test(n))
    return 'Seu lash lifting já está pedindo renovação. 👁️'
  if (/unha|manicure|pedicure|esmalta|alongamento|fibra de vidro|blindagem|nail|gel/.test(n))
    return 'Suas unhas já estão pedindo manutenção. 💅'
  if (/c[ií]lio|lash|fio a fio|volume russo/.test(n))
    return 'Seus cílios já estão prontos para a manutenção. 👁️'
  if (/sobrancelha|brow|henna/.test(n))
    return 'Suas sobrancelhas já estão pedindo um novo design. ✨'
  if (/laser/.test(n)) return 'Chegou a hora da próxima sessão de laser. ✨'
  if (/depila|cera|virilha|bu[çc]o|axila|perna/.test(n))
    return 'Chegou a hora de renovar a depilação. ✨'
  if (/barba/.test(n)) return 'Sua barba já está pedindo um trato. 💈'
  if (/progressiva|alisamento|selagem|botox capilar|relaxamento/.test(n))
    return 'Seu cabelo já está pedindo um novo tratamento. 💆‍♀️'
  if (/mecha|luzes|balayage|iluminad|platinad/.test(n))
    return 'Suas mechas já estão pedindo um retoque. 💇‍♀️'
  if (/colora[çc][ãa]o|tintura|raiz|retoque|tonaliza/.test(n))
    return 'Sua raiz já está pedindo retoque. 💇‍♀️'
  if (/corte|degrad|fade/.test(n)) return 'Seu corte já está pedindo manutenção. ✂️'
  if (/limpeza de pele/.test(n)) return 'Sua pele já está pronta para uma nova limpeza. 🧖‍♀️'
  return 'Chegou a hora da sua manutenção. ✨'
}
