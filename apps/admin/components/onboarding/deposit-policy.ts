import type { Payload, Service } from './model.ts'

export function isSpecialService(service: Pick<Service, 'bookingMode'>) {
  return service.bookingMode === 'manual_release'
}

export function serviceNeedsDeposit(service: Service, preferences: Payload['preferences']) {
  switch (preferences.depositScope ?? 'none') {
    case 'all':
      return true
    case 'special':
      return isSpecialService(service)
    case 'selected':
      return service.depositRequired === true
    case 'threshold':
      // A quote/from price is not a final agreed price. Resolve at checkout, not here.
      return (
        service.priceType === 'fixed' &&
        service.priceCents > (preferences.depositThresholdCents ?? 30000)
      )
    default:
      return false
  }
}

/**
 * What this service asks as a deposit, in cents. Null when it cannot be known yet: no price
 * ("sob consulta") or no usable percent. "A partir de" counts on the starting price.
 */
export function depositAmountCents(service: Service, clinicPercent: number | undefined) {
  if (service.priceType === 'quote' || service.priceCents <= 0) return null
  if (service.depositMode === 'fixed' && service.depositCents != null && service.depositCents > 0)
    return Math.min(service.priceCents, service.depositCents)
  const percent = service.depositMode === 'percent' ? service.depositPercent : clinicPercent
  if (percent == null || !Number.isInteger(percent) || percent < 1 || percent > 100) return null
  return Math.min(service.priceCents, Math.max(1, Math.round((service.priceCents * percent) / 100)))
}

/**
 * The onboarding only offers an explicit selection. Older scopes become the same services
 * marked one by one. Returns the same object when nothing changes.
 */
export function normalizeLegacyDepositScope(payload: Payload): Payload {
  const preferences = payload.preferences
  const scope = preferences.depositScope ?? 'none'
  if (scope === 'none' || scope === 'selected') return payload
  return {
    ...payload,
    preferences: { ...preferences, depositScope: 'selected' },
    services: payload.services.map((service) => {
      const required = serviceNeedsDeposit(service, preferences)
      return service.depositRequired === required
        ? service
        : { ...service, depositRequired: required }
    }),
  }
}

/**
 * How a group of services charges the deposit: a share of the price or the same amount for all.
 * "percent" with no own value follows the space's general percent.
 */
export type DepositRule = {
  kind: 'percent' | 'fixed'
  percent: number | null
  cents: number | null
}

/** The rule the charged services of a group already follow (percent when they differ). */
export function groupDepositRule(
  services: Service[],
  clinicPercent: number | undefined,
): DepositRule {
  const charged = services.filter((service) => service.depositRequired)
  const fixed = charged.length > 0 && charged.every((service) => service.depositMode === 'fixed')
  if (fixed) return { kind: 'fixed', percent: null, cents: charged[0]?.depositCents ?? null }
  const own = charged.every((service) => service.depositMode === 'percent')
    ? (charged[0]?.depositPercent ?? null)
    : null
  return { kind: 'percent', percent: own ?? clinicPercent ?? null, cents: null }
}

/**
 * Applies one rule to the given services. A percent equal to the space's general one follows it
 * (so changing the general percent later moves them too).
 */
export function applyDepositRule(payload: Payload, ids: string[], rule: DepositRule): Payload {
  const selected = new Set(ids)
  const general = payload.preferences.depositPercent
  const patch: Partial<Service> =
    rule.kind === 'fixed'
      ? { depositMode: 'fixed', depositCents: rule.cents, depositPercent: null }
      : rule.percent == null || rule.percent === general
        ? { depositMode: 'inherit', depositCents: null, depositPercent: null }
        : { depositMode: 'percent', depositPercent: rule.percent, depositCents: null }
  return {
    ...payload,
    services: payload.services.map((service) =>
      selected.has(service.id) ? { ...service, ...patch } : service,
    ),
  }
}

/** Turning the deposit on for the first time pre-marks special treatments, as recommended. */
export function withDepositEnabled(payload: Payload, enabled: boolean): Payload {
  const preferences = {
    ...payload.preferences,
    depositScope: enabled ? ('selected' as const) : ('none' as const),
    // The base for services that follow the general percent, also when the space picks a fixed
    // amount (new services in the panel start from it). Adjustable on the same screen.
    ...(enabled && payload.preferences.depositPercent == null ? { depositPercent: 30 } : {}),
  }
  if (!enabled) return { ...payload, preferences }
  const next = normalizeLegacyDepositScope({ ...payload, preferences })
  if (next.services.some((service) => service.depositRequired)) return next
  return {
    ...next,
    services: next.services.map((service) =>
      isSpecialService(service) ? { ...service, depositRequired: true } : service,
    ),
  }
}

export function setServicesDeposit(payload: Payload, ids: string[], required: boolean): Payload {
  const selected = new Set(ids)
  return {
    ...payload,
    services: payload.services.map((service) =>
      selected.has(service.id) && (service.depositRequired === true) !== required
        ? { ...service, depositRequired: required }
        : service,
    ),
  }
}

/** Blocks continuing with a deposit turned on but not fully configured. */
export function depositProblem(payload: Payload): { field: string; message: string } | null {
  const preferences = payload.preferences
  if ((preferences.depositScope ?? 'none') === 'none') return null
  if (preferences.depositPercent == null)
    return { field: 'depositPercent', message: 'Escolha quanto do preço será pago como sinal.' }
  const charged = payload.services.filter((service) => serviceNeedsDeposit(service, preferences))
  if (!charged.length)
    return {
      field: 'depositServices',
      message: 'Escolha ao menos um serviço com sinal, ou marque “Não, por enquanto”.',
    }
  if (
    charged.some(
      (service) =>
        service.depositMode === 'fixed' && !(service.depositCents && service.depositCents > 0),
    )
  )
    return { field: 'depositFixed', message: 'Informe o valor do sinal em reais.' }
  return null
}

export function depositSummary(payload: Payload) {
  const preferences = payload.preferences
  if ((preferences.depositScope ?? 'none') === 'none')
    return 'Sem sinal. Todas as reservas gratuitas.'
  const withDeposit = payload.services.filter((service) =>
    serviceNeedsDeposit(service, preferences),
  )
  const special = withDeposit.filter(isSpecialService).length
  const free = payload.services.length - withDeposit.length
  const count = `${withDeposit.length} ${withDeposit.length === 1 ? 'serviço' : 'serviços'}`
  const specialNote =
    special > 0 && special === withDeposit.length
      ? special === 1
        ? ' especial'
        : ' especiais'
      : special
        ? ` (${special} ${special === 1 ? 'especial' : 'especiais'})`
        : ''
  const rest = free ? ` Os demais: reserva gratuita.` : ''
  const percent =
    preferences.depositPercent == null ? 'Percentual a definir' : `${preferences.depositPercent}%`
  return `${percent} de sinal em ${count}${specialNote}, abatido do total.${rest} ${preferences.acceptInApp ? 'Cobrado no app.' : 'Pago no Pix do espaço.'}`
}
