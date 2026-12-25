// Modo demonstração (EXPO_PUBLIC_DEMO=1): o app roda sem conta e sem servidor, com o espaço
// fictício "Aurora Lume Estética". Serve para prints e vídeos de divulgação. Em produção a variável
// não existe e nada daqui é usado. Nenhuma pessoa, telefone ou endereço é real.
import { SCENARIO, scenario, scenarioAccount, scenarioAvailability } from './demo-scenario'

export const DEMO = process.env.EXPO_PUBLIC_DEMO === '1'

const SLUG = 'aurora-lume'
const DAY = 86_400_000

const pad = (n: number) => String(n).padStart(2, '0')
const dateOf = (offset: number) => {
  const day = new Date(Date.now() + offset * DAY)
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

const record = {
  version: 2,
  level: 1,
  answeredAt: new Date(Date.now() - 80 * DAY).toISOString(),
  answers: { sex: 'female', birthDate: '1991-03-14', allergies: 'no', cosmeticAllergy: 'no' },
}
// Fotos fictícias geradas por IA: servidas pelo painel em desenvolvimento (apps/admin/public/demo-dev).
const ASSETS = (process.env.EXPO_PUBLIC_DEMO_ASSETS ?? 'http://localhost:3000/demo-dev').replace(/\/$/, '')
export const DEMO_PHOTO = `${ASSETS}/cliente-01.webp`

const summary = {
  slug: SLUG,
  code: 'AL-2026',
  name: 'Aurora Lume Estética',
  theme: 'rosa',
  logoUrl: null,
  city: 'São Paulo',
  address: 'Rua Oscar Freire, 1200 · Jardins',
  category: 'Estética',
  mapQuery: 'Rua Oscar Freire 1200 São Paulo',
  anamnesisLevel: 1,
  demo: false,
}

type Svc = [string, string, string, number, 'fixed' | 'from' | 'quote', number, string, string, number?]
const catalog: Svc[] = [
  ['s1', 'Limpeza de pele profunda', 'Estética facial', 16000, 'fixed', 60, 'instant', 'Higienização, extração e máscara calmante para uma pele leve e viçosa.'],
  ['s2', 'Drenagem linfática', 'Estética corporal', 14000, 'fixed', 60, 'instant', 'Massagem suave que reduz o inchaço e devolve a sensação de leveza.'],
  ['s3', 'Depilação a laser', 'Depilação', 19000, 'from', 40, 'instant', 'Resultado duradouro, com conforto e acompanhamento a cada sessão.'],
  ['s4', 'Design de sobrancelhas', 'Sobrancelhas', 6500, 'fixed', 40, 'instant', 'Formato pensado para o seu rosto, com acabamento delicado.'],
  ['s5', 'Massagem relaxante', 'Massoterapia', 18000, 'fixed', 60, 'instant', 'Uma pausa para desacelerar, soltar a tensão e cuidar de você.'],
  ['s6', 'Peeling de diamante', 'Estética facial', 22000, 'fixed', 50, 'instant', 'Renovação suave da pele, com brilho imediato.', 15],
  ['s7', 'Microagulhamento', 'Estética avançada', 30000, 'fixed', 75, 'request', 'Estimula o colágeno e uniformiza a textura da pele.'],
  ['s8', 'Hidratação facial', 'Estética facial', 12000, 'fixed', 45, 'instant', 'Hidratação profunda para uma pele macia e luminosa.'],
]
const services = catalog.map(([id, name, category, priceCents, priceType, durationMinutes, bookingMode, description, promo]) => ({
  id,
  name,
  category,
  description,
  priceCents,
  priceType,
  durationMinutes,
  bookingMode,
  promoPercent: promo ?? null,
  promoPriceCents: promo ? Math.round((priceCents * (100 - promo)) / 100) : null,
}))
const byId = Object.fromEntries(services.map((item) => [item.id, item]))

const team = [
  { id: 'p1', name: 'Dra. Aurora Lume', role: 'Esteticista', photoUrl: null, gender: 'female' },
  { id: 'p2', name: 'Bianca Reis', role: 'Terapeuta', photoUrl: null, gender: 'female' },
  { id: 'p3', name: 'Tiago Moreira', role: 'Massoterapeuta', photoUrl: null, gender: 'male' },
]

type Booked = {
  id: string
  serviceId: string
  date: string
  clock: string
  status: 'confirmed' | 'completed' | 'canceled' | 'scheduled'
  professional: number
  paid: boolean
}
const booked: Booked[] = [
  { id: 'd1', serviceId: 's1', date: dateOf(2), clock: '14:30', status: 'confirmed', professional: 0, paid: false },
  { id: 'd2', serviceId: 's5', date: dateOf(9), clock: '10:00', status: 'confirmed', professional: 2, paid: true },
  { id: 'd3', serviceId: 's4', date: dateOf(-12), clock: '16:00', status: 'completed', professional: 1, paid: true },
  { id: 'd4', serviceId: 's2', date: dateOf(-30), clock: '11:00', status: 'completed', professional: 1, paid: true },
  { id: 'd5', serviceId: 's8', date: dateOf(-52), clock: '09:30', status: 'completed', professional: 0, paid: true },
  { id: 'd6', serviceId: 's6', date: dateOf(-75), clock: '15:00', status: 'completed', professional: 0, paid: true },
]

function asApi(item: Booked) {
  const service = byId[item.serviceId]
  const startsAt = `${item.date}T${item.clock}:00-03:00`
  const endsAt = new Date(Date.parse(startsAt) + service.durationMinutes * 60_000).toISOString()
  const price = service.promoPriceCents ?? service.priceCents
  return {
    id: item.id,
    start: { date: item.date, clock: item.clock },
    startsAt,
    endsAt,
    status: item.status,
    presenceConfirmed: true,
    source: 'client',
    priceCents: price,
    priceType: 'fixed',
    priceAgreed: true,
    previousStartsAt: null,
    rescheduledAt: null,
    updatedAt: new Date().toISOString(),
    createdAt: new Date(Date.now() - 20 * DAY).toISOString(),
    paymentMethod: item.paid ? 'pix' : 'local',
    paid: item.paid,
    service: { id: service.id, name: service.name, category: service.category },
    professional: { id: team[item.professional].id, name: team[item.professional].name },
  }
}

function availability(url: URL) {
  const date = url.searchParams.get('date') ?? dateOf(1)
  const slots: Record<string, string[]> = {}
  for (let i = 0; i < 21; i++) {
    const day = new Date(`${date}T12:00:00-03:00`)
    day.setDate(day.getDate() + i)
    if (day.getDay() === 0) continue
    const key = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
    const all = ['09:00', '10:00', '11:00', '13:30', '14:30', '15:30', '16:30', '17:30']
    slots[key] = all.filter((_, index) => (index + i) % 4 !== 1)
  }
  const service = byId[url.searchParams.get('serviceId') ?? 's1'] ?? services[0]
  return {
    date,
    lastDate: Object.keys(slots).at(-1) ?? date,
    durationMinutes: service.durationMinutes,
    bookingMode: service.bookingMode,
    choose: true,
    deposit: null,
    inAppPayments: true,
    professionals: team,
    slots,
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function route(url: URL, method: string, body: unknown) {
  const path = url.pathname
  if (SCENARIO) {
    const answer = scenarioAccount(url, method, body, SLUG) ?? scenario(url, method, body, SLUG)
    if (answer) return answer
  }
  if (path === '/api/espacos') return json({ spaces: [summary] })
  if (path === `/api/espacos/${SLUG}`)
    return json({
      summary,
      clinic: {
        services,
        whatsapp: '+5511900000000',
        homeService: null,
        banners: [],
        clientApp: { services: ['s1', 's6', 's2', 's5'] },
        featured: [],
        servicePhotos: [],
      },
    })
  if (path === '/client/me' && method === 'GET')
    return json({
      profile: {
        name: 'Helena Duarte',
        email: 'helena@exemplo.com',
        phone: '+5511981230001',
        anamnesis: record,
        photo: DEMO_PHOTO,
        createdAt: new Date(Date.now() - 120 * DAY).toISOString(),
      },
      spaces: [
        {
          slug: SLUG,
          shareAnamnesis: true,
          ownAnamnesis: record,
          ownPhoto: DEMO_PHOTO,
          requiredLevel: 1,
          linkedAt: new Date(Date.now() - 90 * DAY).toISOString(),
        },
      ],
    })
  if (!path.startsWith(`/client/spaces/${SLUG}`)) return json({})
  const rest = path.slice(`/client/spaces/${SLUG}`.length)
  if (rest === '/appointments' && method === 'GET')
    return json({
      policy: {
        allowCancellation: true,
        cancellationNoticeMinutes: 1440,
        reschedulingNoticeMinutes: 1440,
        instructions: 'Chegue 10 minutos antes e evite exposição ao sol nas 24 horas anteriores.',
        deposit: null,
      },
      appointments: booked.map(asApi),
      vouchers: [],
      voucherNotices: [],
    })
  if (rest === '/appointments' && method === 'POST') {
    const input = body as { serviceId: string; professionalId?: string; localStartsAt: string }
    const [date, clock] = input.localStartsAt.split('T')
    const id = `d${booked.length + 1}`
    booked.unshift({
      id,
      serviceId: input.serviceId,
      date,
      clock: clock.slice(0, 5),
      status: 'confirmed',
      professional: Math.max(0, team.findIndex((member) => member.id === input.professionalId)),
      paid: false,
    })
    return json({ id, status: 'confirmed', deposit: null, payment: null })
  }
  if (rest.endsWith('/cancel') && method === 'POST') {
    const item = booked.find((row) => rest.includes(`/${row.id}/`))
    if (item) item.status = 'canceled'
    return json({ ok: true })
  }
  if (rest === '/availability') {
    const data = availability(url)
    // The API lists the free times of that day per professional.
    const slots = Object.fromEntries(team.map((item) => [item.id, data.slots[data.date] ?? []]))
    return json(SCENARIO ? scenarioAvailability(url, { ...data, slots }) : { ...data, slots })
  }
  if (rest === '/open-days') {
    const days = Object.keys(availability(url).slots)
    return json({ days, professionals: team })
  }
  if (rest === '/anamnesis-settings') return json({ level: 1, extra: [], hidden: [] })
  if (rest === '/packages') return json({ payment: { clinic: true, app: true }, packages: [] })
  if (rest === '/my-packages') return json({ packages: [] })
  if (rest === '/gifts') return json({ gifts: [] })
  if (SCENARIO) {
    console.error('[demo] sem resposta:', method, path)
    return json({ error: `Scenario: ${method} ${rest}` }, 501)
  }
  return json({})
}

export const demoUser = {
  uid: 'demo-helena',
  email: 'helena@exemplo.com',
  displayName: 'Helena Duarte',
  providerData: [{ providerId: 'password' }],
  getIdToken: async () => 'demo',
}
export const demoAuth = { currentUser: demoUser, languageCode: 'pt-BR' }

/** Same signature as onAuthStateChanged, always signed in. */
export function demoListen(...args: unknown[]) {
  const callback = args.find((item) => typeof item === 'function') as
    | ((user: typeof demoUser | null) => void)
    | undefined
  console.log('[demo] listen', args.map((item) => typeof item).join(','))
  setTimeout(() => callback?.(demoUser), 0)
  return () => {}
}

if (DEMO && typeof globalThis.fetch === 'function') {
  const original = globalThis.fetch.bind(globalThis)
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    let url: URL | null = null
    try {
      url = new URL(href)
    } catch {
      url = null
    }
    const mine =
      url &&
      (url.pathname.startsWith('/client/') ||
        url.pathname.startsWith('/api/espacos') ||
        url.pathname === '/client/me')
    if (!url || !mine) return original(input as RequestInfo, init)
    let body: unknown = null
    try {
      body = init?.body ? JSON.parse(String(init.body)) : null
    } catch {
      body = null
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
    return route(url, init?.method ?? 'GET', body)
  }) as typeof fetch
}
