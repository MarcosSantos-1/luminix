// Cenário de teste do modo demonstração (EXPO_PUBLIC_DEMO=1 e EXPO_PUBLIC_DEMO_SCENARIO=1): os
// casos que a demonstração de divulgação não mostra (sinal por Pix, cancelamento com perda,
// presente por Pix, voucher, combo, serviço que não é para ela). Tudo fictício, sem servidor. As
// respostas copiam o formato de apps/api/src/modules/client. Rota sem resposta aqui e na
// demonstração falha alto (501), para o teste não passar por engano.
//
// EXPO_PUBLIC_DEMO_SCENARIO=app: pagamentos pelo app ligados (Stripe). Qualquer outro valor: só o
// Pix do espaço.
import { optionalSteps } from '@luminix/contracts/anamnesis'

const variant = process.env.EXPO_PUBLIC_DEMO_SCENARIO ?? ''
export const SCENARIO = Boolean(variant)
const inApp = variant === 'app'

const HOUR = 3_600_000
const pix = {
  code: '00020126330014br.gov.bcb.pix0111000000000005204000053039865802BR5911AURORA LUME6009SAO PAULO62070503***6304TEST',
  key: '00000000000',
  keyType: 'cpf',
  holder: 'Aurora Lume',
}
const today = new Date(Date.now() - 3 * HOUR)
const dayFrom = (days: number) =>
  new Date(today.getTime() + days * 24 * HOUR).toISOString().slice(0, 10)

type Row = Record<string, unknown> & { id: string; startsAt: string; status: string }
type Money = {
  deposit?: { cents: number; status: string; disputed?: boolean }
  online?: { status: string; kind: string; amountCents: number }
}
function visit(
  id: string,
  service: [string, string, string, number],
  day: number,
  clock: string,
  minutes: number,
  extra: Record<string, unknown> & Money = {},
): Row {
  const { deposit, online, ...rest } = extra
  const startsAt = `${dayFrom(day)}T${clock}:00-03:00`
  const owed = deposit && ['awaiting', 'reported'].includes(deposit.status)
  return {
    id,
    start: { date: dayFrom(day), clock },
    startsAt,
    endsAt: new Date(Date.parse(startsAt) + minutes * 60_000).toISOString(),
    status: 'confirmed',
    source: 'client',
    priceCents: service[3],
    priceType: 'fixed',
    priceAgreed: false,
    atHome: false,
    homeAddress: null,
    proposedStart: null,
    homeFeeCents: 0,
    previousStartsAt: null,
    rescheduledAt: null,
    updatedAt: new Date().toISOString(),
    createdAt: new Date(Date.now() - 48 * HOUR).toISOString(),
    paymentMethod: online ? 'pix' : 'local',
    paid: false,
    paidCents: online?.status === 'paid' ? online.amountCents : 0,
    presenceConfirmed: true,
    onlinePayment: online ? { dueAt: null, ...online } : null,
    canceledBySpace: false,
    cancelReason: null,
    service: { id: service[0], name: service[1], category: service[2] },
    package: null,
    professional: { id: 'p1', name: 'Dra. Aurora Lume' },
    // Without a deadline: the due time is the visit's own start (0118).
    deposit: deposit
      ? { disputed: false, ...deposit, dueAt: startsAt, pix: owed ? pix : null }
      : null,
    ...rest,
  }
}
const skin: [string, string, string, number] = [
  's1',
  'Limpeza de pele profunda',
  'Estética facial',
  16000,
]
const relax: [string, string, string, number] = ['s5', 'Massagem relaxante', 'Massoterapia', 18000]
const drain: [string, string, string, number] = [
  's2',
  'Drenagem linfática',
  'Estética corporal',
  14000,
]

const rows: Row[] = [
  visit('awaiting', skin, 3, '10:00', 60, {
    status: 'scheduled',
    deposit: { cents: 4800, status: 'awaiting' },
  }),
  visit('disputed', skin, 4, '11:00', 60, {
    status: 'scheduled',
    deposit: { cents: 4800, status: 'awaiting', disputed: true },
  }),
  visit('reported', relax, 5, '15:00', 60, {
    status: 'scheduled',
    deposit: { cents: 5400, status: 'reported' },
  }),
  visit('late', relax, 1, '09:00', 60, { deposit: { cents: 5400, status: 'confirmed' } }),
  visit('closed', drain, 6, '09:00', 60),
  visit('booked-by-space', drain, 2, '16:00', 60, { source: 'staff', presenceConfirmed: false }),
  visit('combo', skin, 7, '11:00', 180, {
    package: { name: 'Dia de cuidado', kind: 'combo', workMinutes: 120 },
  }),
  visit('paid-deposit', relax, 8, '14:00', 60, {
    online: { status: 'paid', kind: 'deposit', amountCents: 9000 },
  }),
  // Already happened, and the space never checked the deposit: it is done, not canceled.
  visit('past-deposit', skin, -2, '10:00', 60, { deposit: { cents: 4800, status: 'reported' } }),
]

const gift = (id: string, recipientName: string, status: string, extra = {}) => ({
  id,
  status,
  recipientName,
  message: null,
  amountCents: 60000,
  packageName: 'Drenagem · 5 sessões',
  url: null,
  claimUntil: null,
  openedAt: null,
  claimedAt: null,
  createdAt: new Date().toISOString(),
  directPix: null as null | Record<string, unknown>,
  usage: null,
  ...extra,
})
const direct = (reported: boolean, disputed: boolean) => ({
  reported,
  disputed,
  contactPhone: '+5511900000000',
  pix: { code: pix.code, key: pix.key, holder: pix.holder },
})
let gifts = [
  gift('g-disputed', 'Marina Teste', 'awaiting', { directPix: direct(true, true) }),
  gift('g-ready', 'Lia Teste', 'ready', {
    url: 'https://luminix.beauty/presente/teste',
    claimUntil: dayFrom(60),
  }),
  gift('g-kept', 'Rosa Teste', 'kept'),
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// Situações da ficha, escolhidas no navegador: localStorage['demo-ficha'] =
//   'nova' (conta sem ficha) | 'nova-conhecida' (sem ficha, sexo, nascimento e CPF já no espaço)
//   'cpf' (falta o CPF) | 'cpf-conhecido' (falta na ficha, mas o espaço já tem)
//   'cpf-conhecido-origem' (idem, e o espaço ainda pergunta como ela o descobriu)
//   'nivel' (ficha de nível menor que o pedido, com as etapas extras desligadas pelo espaço)
//   'nivel-origem' (idem, e pergunta a origem) | 'pronta-origem' (só falta a origem).
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//2Q=='
const situation = () =>
  (typeof localStorage === 'undefined' ? null : localStorage.getItem('demo-ficha')) ?? ''
const identity = { sex: 'female', birthDate: '1991-03-14' }
let saved: { level: number; answers: Record<string, unknown>; photo: string } | null = null
let discovered = false

/** The account and its record, only when a record situation was chosen. */
export function scenarioAccount(url: URL, method: string, input: unknown, slug: string) {
  const which = situation()
  if (!which) return null
  const known = which.includes('conhecid')
  // Everything the higher level adds is turned off: no question left, but the level is not saved.
  const higher = which.startsWith('nivel')
  const base = {
    version: 2,
    level: higher ? 2 : 1,
    answeredAt: new Date(Date.now() - 24 * HOUR).toISOString(),
    photo: JPEG,
    answers: {
      ...identity,
      allergies: 'no',
      cosmeticAllergy: 'no',
      ...(higher ? { pregnant: 'no', aestheticReaction: 'no' } : {}),
      ...(higher || which.startsWith('pronta') ? { cpf: '52998224725' } : {}),
    },
  }
  const record = saved
    ? { ...base, ...saved, answeredAt: new Date().toISOString() }
    : which.startsWith('nova')
      ? null
      : base
  if (url.pathname === '/client/me/identity')
    return json(known ? { ...identity, cpf: true } : { cpf: false })
  if (url.pathname === '/client/me' && method === 'GET')
    return json({
      profile: {
        name: 'Helena Duarte',
        email: 'helena@exemplo.com',
        phone: '+5511981230001',
        anamnesis: record,
        photo: record?.photo ?? null,
        createdAt: base.answeredAt,
      },
      spaces: [
        {
          slug,
          shareAnamnesis: true,
          ownAnamnesis: null,
          ownPhoto: null,
          requiredLevel: higher ? 3 : 1,
          hidden: higher ? optionalSteps : [],
          identityRequired: true,
          discoveryPending: which.endsWith('origem') && !discovered,
          linkedAt: base.answeredAt,
        },
      ],
    })
  if (url.pathname.endsWith('/anamnesis-settings'))
    return json({ level: higher ? 3 : 1, extra: [], hidden: higher ? optionalSteps : [] })
  if (url.pathname === '/client/me/anamnesis' && method === 'PUT') {
    const body = input as NonNullable<typeof saved> & {
      consent: boolean
      document?: string
      space?: string
    }
    // Same checks as the API: known answers are filled in by the server, not demanded.
    const answers = { ...body.answers, ...(known ? { ...identity, cpf: '52998224725' } : {}) }
    const missing = ['sex', 'birthDate', 'allergies', 'cosmeticAllergy'].filter(
      (key) => !(key in answers),
    )
    const valid = body.consent === true && /^data:image\/jpeg;base64,/.test(body.photo)
    console.log('[demo] ficha enviada', JSON.stringify({ ...body, photo: body.photo.length }))
    if (missing.length || !valid) return json({ error: `Missing ${missing.join()}` }, 400)
    if (body.space && !('cpf' in answers) && !body.document)
      return json({ error: 'Identification required' }, 400)
    saved = { level: body.level, answers, photo: body.photo }
    return json({ ok: true })
  }
  if (url.pathname.endsWith('/discovery') && method !== 'GET') {
    discovered = true
    console.log('[demo] origem enviada', JSON.stringify(input))
    return json({ ok: true })
  }
  return null
}

/** Null: the marketing demo answers. */
export function scenario(url: URL, method: string, input: unknown, slug: string) {
  const base = `/client/spaces/${slug}`
  if (!url.pathname.startsWith(base)) return null
  const rest = url.pathname.slice(base.length)
  const body = (input ?? {}) as Record<string, string>
  if (rest === '/appointments' && method === 'GET')
    return json({
      blockedServiceIds: ['s4'],
      policy: {
        allowCancellation: true,
        cancellationNoticeMinutes: 1440,
        reschedulingNoticeMinutes: 1440,
        instructions: 'Chegue 10 minutos antes.',
        retention: { lateChangePercent: 50, noShowPercent: 100 },
        deposit: {
          percent: 30,
          serviceIds: ['s1', 's3', 's5'],
          amounts: ['s1', 's3', 's5'].map((id) => ({ id, percent: null, cents: null })),
        },
      },
      vouchers: [
        { id: 'v-percent', type: 'percent', value: 10, expiresOn: dayFrom(30), serviceId: null },
        { id: 'v-free', type: 'service', value: 0, expiresOn: dayFrom(20), serviceId: 's8' },
      ],
      voucherNotices: [],
      appointments: rows,
    })
  if (rest === '/appointments' && method === 'POST') {
    if (body.serviceId === 's7') return json({ error: 'Client sex required' }, 409)
    const id = `new-${rows.length}`
    const [date, clock] = body.localStartsAt.split('T')
    const deposited = body.deposit === 'pix' && ['s1', 's3', 's5'].includes(body.serviceId)
    const row = visit(id, body.serviceId === 's5' ? relax : skin, 0, clock.slice(0, 5), 60, {
      status: deposited ? 'scheduled' : 'confirmed',
      deposit: deposited
        ? { cents: body.voucherId === 'v-percent' ? 4320 : 4800, status: 'awaiting' }
        : undefined,
    })
    row.start = { date, clock: clock.slice(0, 5) }
    row.startsAt = `${body.localStartsAt}:00-03:00`
    row.endsAt = new Date(Date.parse(row.startsAt) + HOUR).toISOString()
    rows.push(row)
    return json({ id, status: row.status, deposit: row.deposit, payment: null }, 201)
  }
  const action = /^\/appointments\/([^/]+)\/([a-z-]+)$/.exec(rest)
  if (action) {
    const row = rows.find((item) => item.id === action[1])
    if (!row) return json({ error: 'Appointment not found' }, 404)
    if (action[2] === 'cancel' && method === 'GET') {
      const deposit = row.deposit as { cents: number; status: string } | null
      const late = row.id === 'late'
      return json({
        closed: row.id === 'closed',
        late,
        deadlineAt: new Date(Date.parse(row.startsAt) - 24 * HOUR).toISOString(),
        noticeMinutes: 1440,
        package: Boolean(row.package),
        paidCents: null,
        refundCents: null,
        ...(deposit
          ? {
              pixDepositCents: deposit.cents,
              pixReturnCents: late ? Math.round(deposit.cents / 2) : deposit.cents,
              pixState: deposit.status,
            }
          : {}),
      })
    }
    if (action[2] === 'cancel') row.status = 'canceled'
    else if (action[2] === 'deposit-paid')
      row.deposit = { ...(row.deposit as object), status: 'reported', disputed: false }
    else if (action[2] === 'confirm') row.presenceConfirmed = true
    else return json({ error: `Scenario: ${method} ${rest}` }, 501)
    return json({ ok: true })
  }
  if (rest === '/packages')
    return json({
      payment: inApp
        ? { clinic: true, app: true, giftPix: false, gifts: true }
        : { clinic: true, app: false, giftPix: true, gifts: true },
      packages: [
        {
          id: 'k-sessions',
          name: 'Drenagem · 5 sessões',
          kind: 'sessions',
          sessions: 5,
          priceCents: 60000,
          validityDays: 180,
          durationMinutes: null,
          singleCents: 70000,
          audience: 'women',
          items: [{ serviceId: 's2', name: 'Drenagem linfática', sessions: 5 }],
        },
        {
          id: 'k-combo',
          name: 'Dia de cuidado',
          kind: 'combo',
          sessions: 1,
          priceCents: 30000,
          validityDays: null,
          durationMinutes: 120,
          singleCents: 34000,
          audience: null,
          items: [
            { serviceId: 's1', name: 'Limpeza de pele profunda', sessions: 1 },
            { serviceId: 's5', name: 'Massagem relaxante', sessions: 1 },
          ],
        },
        {
          id: 'k-blocked',
          name: 'Sobrancelhas · 3 sessões',
          kind: 'sessions',
          sessions: 3,
          priceCents: 15000,
          validityDays: null,
          durationMinutes: null,
          singleCents: null,
          audience: null,
          items: [{ serviceId: 's4', name: 'Design de sobrancelhas', sessions: 3 }],
        },
      ],
    })
  if (rest === '/my-packages')
    return json({
      packages: [
        {
          id: 'own-1',
          catalogId: 'k-sessions',
          name: 'Drenagem · 5 sessões',
          kind: 'sessions',
          sessionsLeft: 3,
          sessionsTotal: 5,
          expiresOn: dayFrom(90),
          giftFrom: 'Clara Teste',
          items: [{ serviceId: 's2', name: 'Drenagem linfática', left: 3 }],
        },
      ],
    })
  if (rest === '/gifts' && method === 'GET') return json({ gifts })
  if (rest === '/gifts' && method === 'POST') {
    const id = `g-new-${gifts.length}`
    if (body.paymentMethod !== 'pix_direct') return json({ error: 'Payment unavailable' }, 400)
    gifts = [
      gift(id, body.recipientName, 'awaiting', { directPix: direct(false, false) }),
      ...gifts,
    ]
    return json({ id, paymentUrl: null }, 201)
  }
  const given = /^\/gifts\/([^/]+)\/([a-z]+)$/.exec(rest)
  if (given && method === 'POST') {
    const item = gifts.find((row) => row.id === given[1])
    if (item && given[2] === 'report') item.directPix = direct(true, false)
    else if (item && given[2] === 'keep') item.status = 'kept'
    else return json({ error: `Scenario: ${method} ${rest}` }, 501)
    return json({ ok: true })
  }
  return null
}

/** What changes in the demo's own availability: deposit, notice and the combo's pause. */
export function scenarioAvailability<T extends { slots: Record<string, string[]> }>(
  url: URL,
  data: T,
) {
  const service = url.searchParams.get('serviceId') ?? ''
  const combo = url.searchParams.get('packageId') === 'k-combo'
  return {
    ...data,
    inAppPayments: inApp,
    cancelNoticeMinutes: 1440,
    deposit: ['s1', 's3', 's5'].includes(service)
      ? { percent: 30, cents: null, online: inApp, pix: !inApp }
      : null,
    ...(combo ? { ends: { p1: { '11:00': '14:00' } } } : {}),
  }
}
