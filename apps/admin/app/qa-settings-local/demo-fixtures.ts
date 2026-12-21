/**
 * Dados 100% fictícios para prints e vídeos de divulgação (rota /demo/gestor, só em desenvolvimento).
 * Espaço: Aurora Lume Estética. Nenhuma pessoa, telefone ou foto é real.
 */
const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

const skins = ['#f2c9a5', '#e0a77d', '#c68a5c', '#8d5a3b', '#f6d6bd', '#a86f47']
const hairs = ['#2b1a12', '#4a2c1a', '#1a1a1f', '#7a4a2a', '#b5651d', '#3b2314']
const backs = [
  ['#ff5fa2', '#7c3aed'],
  ['#fb923c', '#e11d48'],
  ['#34d399', '#0ea5e9'],
  ['#f472b6', '#f59e0b'],
  ['#818cf8', '#ec4899'],
  ['#2dd4bf', '#6366f1'],
]

/** Retrato ilustrado (silhueta com cores variadas): não é foto de ninguém. */
function avatar(seed: number) {
  const [a, b] = backs[seed % backs.length]
  const skin = skins[(seed * 3) % skins.length]
  const hair = hairs[(seed * 5) % hairs.length]
  const long = seed % 3 !== 0
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="128" height="128" fill="url(#g)"/>${
    long ? `<path d="M30 66c0-30 14-46 34-46s34 16 34 46v34H30z" fill="${hair}"/>` : ''
  }<path d="M18 128c2-26 20-38 46-38s44 12 46 38z" fill="#fff" fill-opacity=".92"/><rect x="55" y="74" width="18" height="20" rx="8" fill="${skin}"/><ellipse cx="64" cy="58" rx="22" ry="25" fill="${skin}"/><path d="M40 56c0-20 11-30 26-30s24 10 22 30c-6-9-14-13-24-13s-18 4-24 13z" fill="${hair}"/></svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

const people: [string, string, number, number, number | null, number | null, number, string | null][] = [
  // nome, telefone, visitas, gasto (centavos), última visita (dias atrás), próxima (dias, negativo = futuro), cliente há (dias), nota
  ['Helena Duarte', '+5511981230001', 14, 238000, 6, -2, 420, 'Prefere horários pela manhã.'],
  ['Larissa Monteiro', '+5511981230002', 9, 156000, 12, -5, 300, null],
  ['Isabela Ferraz', '+5511981230003', 22, 412000, 3, -1, 610, 'Alergia a fragrâncias fortes.'],
  ['Camila Nogueira', '+5511981230004', 5, 72000, 20, null, 150, null],
  ['Bianca Almeida', '+5511981230005', 11, 198000, 9, -7, 380, null],
  ['Letícia Barros', '+5511981230006', 3, 45000, 28, null, 90, 'Veio por indicação da Helena.'],
  ['Marina Teixeira', '+5511981230007', 17, 305000, 5, -3, 520, null],
  ['Fernanda Queiroz', '+5511981230008', 7, 121000, 15, null, 240, null],
  ['Rafaela Campos', '+5511981230009', 2, 31000, 7, -9, 40, null],
  ['Aline Siqueira', '+5511981230010', 13, 224000, 11, -4, 460, null],
  ['Patrícia Moura', '+5511981230011', 6, 98000, 33, null, 200, 'Gestante (2º trimestre).'],
  ['Juliana Prado', '+5511981230012', 10, 176000, 8, -6, 330, null],
  ['Vanessa Lacerda', '+5511981230013', 4, 62000, 45, null, 120, null],
  ['Tatiane Rezende', '+5511981230014', 8, 134000, 14, -8, 280, null],
  ['Débora Santana', '+5511981230015', 1, 15000, 2, null, 12, null],
  ['Carolina Esteves', '+5511981230016', 19, 356000, 4, -2, 590, null],
  ['Renata Vilela', '+5511981230017', 6, 88000, 18, null, 210, null],
  ['Gabriela Fontes', '+5511981230018', 12, 207000, 10, -11, 400, null],
  ['Priscila Andrade', '+5511981230019', 3, 54000, 25, null, 70, null],
  ['Mônica Trindade', '+5511981230020', 15, 281000, 7, -5, 480, null],
  ['Natália Brandão', '+5511981230021', 2, 28000, 6, -12, 30, null],
  ['Sabrina Cardoso', '+5511981230022', 9, 149000, 16, null, 260, null],
]

// A foto 21 é de um homem: o cadastro dele sai da demonstração (as fotos seguem pelo número original).
export const demoClients = people.map(([name, phone, done, spent, last, next, since, notes], index) => ({
  id: `demo-client-${index}`,
  display_name: name,
  contact_phone: phone,
  contact_email: `${name.split(' ')[0].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')}@exemplo.com`,
  birth_date: `199${index % 10}-${String(((index * 5) % 12) + 1).padStart(2, '0')}-${String(((index * 7) % 27) + 1).padStart(2, '0')}`,
  notes,
  status: 'active',
  created_at: ago(since),
  sex: 'female',
  marketing_opt_in: index % 3 !== 0,
  linked: index % 2 === 0,
  account_photo: false,
  photo_url: index < 22 ? `/demo-dev/cliente-${String(index + 1).padStart(2, '0')}.webp` : avatar(index),
  photo_large_url: index < 22 ? `/demo-dev/cliente-${String(index + 1).padStart(2, '0')}.webp` : avatar(index),
  tax_id_masked: null,
  appointment_count: done + (next == null ? 0 : 1),
  completed_count: done,
  spent_cents: spent,
  last_visit_at: last == null ? null : ago(last),
  next_visit_at: next == null ? null : ago(next),
  anamnesis: index % 4 === 0 ? { level: 2, answeredAt: ago(40), by: 'client' } : null,
})).filter((client) => client.display_name !== 'Natália Brandão')

const team = ['Dra. Aurora Lume', 'Bianca Reis', 'Tiago Moreira']
const svc: [string, number][] = [
  ['Limpeza de pele profunda', 16000],
  ['Drenagem linfática', 14000],
  ['Depilação a laser', 19000],
  ['Peeling de diamante', 22000],
  ['Massagem relaxante', 18000],
  ['Design de sobrancelhas', 6500],
  ['Microagulhamento', 30000],
  ['Hidratação facial', 12000],
]

/** Agenda da semana atual: hoje cheio, o resto distribuído, vários status. */
export function demoAgenda() {
  const base = new Date()
  base.setHours(0, 0, 0, 0)
  const at = (offset: number, time: string) => {
    const day = new Date(base)
    day.setDate(day.getDate() + offset)
    return `${iso(day)}T${time}:00-03:00`
  }
  const slots = ['08:30', '09:30', '10:30', '11:30', '13:30', '14:30', '15:30', '16:30', '17:30']
  const rows: unknown[] = []
  let n = 0
  for (let offset = -2; offset <= 5; offset++) {
    const count = offset === 0 ? 8 : 3 + ((offset + 5) % 4)
    for (let i = 0; i < count; i++) {
      const client = demoClients[(n * 3) % demoClients.length]
      const [service, price] = svc[(n * 5) % svc.length]
      const time = slots[i % slots.length]
      const hour = Number(time.slice(0, 2))
      const past = offset < 0 || (offset === 0 && i < 3)
      const status = past
        ? offset === -1 && i === 2
          ? 'no_show'
          : 'completed'
        : offset === 0 && i === 3
          ? 'confirmed'
          : (n + offset) % 5 === 0
            ? 'scheduled'
            : 'confirmed'
      rows.push({
        id: `demo-appt-${n}`,
        starts_at: at(offset, time),
        ends_at: at(offset, `${String(hour + 1).padStart(2, '0')}${time.slice(2)}`),
        previous_starts_at: n % 9 === 4 ? at(offset - 1, time) : null,
        status,
        override_reasons: [],
        notes: null,
        price_cents: price,
        paid: status === 'completed' || n % 4 === 1,
        client_id: client.id,
        client_name: client.display_name,
        client_phone: client.contact_phone,
        client_photo_url: client.photo_url,
        client_notes: client.notes,
        service_name: service,
        professional_name: team[n % team.length],
      })
      n++
    }
  }
  return rows
}

export function demoDashboard(base: Record<string, unknown>) {
  const today = iso(new Date())
  const rows = (demoAgenda() as Record<string, unknown>[]).filter((row) =>
    String(row.starts_at).startsWith(today),
  )
  const appointments = rows.map((row) => ({
    id: row.id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    previousStartsAt: null,
    status: row.status,
    clientId: row.client_id,
    client: row.client_name,
    phone: row.client_phone,
    photoUrl: row.client_photo_url,
    clientNotes: row.client_notes,
    notes: null,
    warnings: [],
    service: row.service_name,
    professional: row.professional_name,
    priceCents: row.price_cents,
    paid: row.paid,
    paidCents: row.paid ? row.price_cents : 0,
    bookingSource: Number(String(row.id).slice(10)) % 2 ? 'client' : 'manager',
    checkedInAt: null,
    priceType: 'fixed',
    promotion: false,
  }))
  return {
    ...base,
    today,
    upcomingWeek: 31,
    activePromotions: 2,
    clients: { newThisMonth: 9, total: demoClients.length + 118 },
    finance: { monthIncomeCents: 1842000, monthExpenseCents: 276000, todayExpectedCents: 138000 },
    lowStock: [
      { name: 'Ácido hialurônico', quantity: 2, unit: 'un' },
      { name: 'Máscara de argila', quantity: 3, unit: 'un' },
    ],
    appointments,
    upcoming: [],
    activity: [
      { entity: 'appointments', action: 'INSERT', label: 'Larissa Monteiro', detail: 'Microagulhamento · hoje 14:30', createdAt: new Date(Date.now() - 4 * 60000).toISOString() },
      { entity: 'finance_entries', action: 'INSERT', label: 'Hidratação facial · Juliana Prado', detail: '120,00', createdAt: new Date(Date.now() - 35 * 60000).toISOString() },
      { entity: 'clinic_clients', action: 'INSERT', label: 'Débora Santana', detail: null, createdAt: new Date(Date.now() - 3 * 3600000).toISOString() },
      { entity: 'inventory_movements', action: 'INSERT', label: 'Ácido hialurônico', detail: 'Saída · saldo 2', createdAt: new Date(Date.now() - 20 * 3600000).toISOString() },
    ],
  }
}

export const demoProfile = (base: Record<string, unknown>) => {
  const copy = structuredClone(base) as {
    clinic: Record<string, unknown>
    profile: Record<string, unknown>
  }
  Object.assign(copy.clinic, { name: 'Aurora Lume Estética', slug: 'aurora-lume' })
  Object.assign(copy.profile, {
    name: 'Aurora Lume Estética',
    ownerName: 'Aurora Lume',
    email: 'contato@auroralume.exemplo',
    instagram: '@auroralume',
  })
  return copy
}

export const demoAccess = {
  state: 'active' as const,
  trialEndsAt: ago(30),
  paidUntil: ago(-25),
  graceEndsAt: null,
  plan: 'monthly' as const,
  paymentMethod: 'card' as const,
  cardStatus: 'active' as const,
  cancelAtPeriodEnd: false,
  complimentary: false,
  hasCustomer: true,
}

const stock: [string, string, string, string, number, number, number][] = [
  ['produto-acido-hialuronico', 'Ácido hialurônico', 'Estética facial', 'un', 2, 4, 28000],
  ['produto-mascara-argila', 'Máscara de argila verde', 'Estética facial', 'un', 3, 5, 6500],
  ['produto-serum-vitamina-c', 'Sérum de vitamina C', 'Estética facial', 'un', 9, 4, 9800],
  ['produto-protetor-solar', 'Protetor solar facial', 'Estética facial', 'un', 14, 6, 5400],
  ['produto-creme-hidratante', 'Creme hidratante', 'Estética facial', 'un', 11, 5, 7200],
  ['produto-luvas', 'Luvas descartáveis', 'Descartáveis', 'cx', 18, 6, 3200],
  ['produto-gel-condutor', 'Gel condutor', 'Aparelhos', 'fr', 7, 3, 4100],
  ['produto-oleo-massagem', 'Óleo de massagem', 'Corporal', 'fr', 6, 3, 5900],
]
export function demoInventory(base: Record<string, unknown>) {
  const items = stock.map(([photo, name, category, unit, quantity, minQuantity, costCents], i) => ({
    id: `demo-i${i}`,
    name,
    category,
    unit,
    quantity,
    minQuantity,
    costCents,
    photoUrl: `/demo-dev/${photo}.webp`,
  }))
  return {
    ...base,
    lowStock: items.filter((item) => item.quantity <= item.minQuantity).length,
    stockValueCents: items.reduce((sum, item) => sum + item.quantity * item.costCents, 0),
    items,
  }
}

const ads = ['limpeza-de-pele', 'drenagem', 'depilacao-laser']
/** Troca a imagem padrão dos criativos de teste pelas peças de demonstração. */
export function demoCreatives<T>(value: T, counter = { n: 0 }): T {
  if (typeof value === 'string')
    return (value === '/marketing/foto-estetica.webp'
      ? `/demo-dev/criativo-${ads[counter.n++ % ads.length]}.webp`
      : value) as T
  if (Array.isArray(value)) return value.map((item) => demoCreatives(item, counter)) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, demoCreatives(item, counter)]),
    ) as T
  return value
}

type Piece = Record<string, unknown>
const feedArts: [string, string, string, string, string][] = [
  // arquivo, título da campanha, manchete, subtítulo, legenda
  ['feed-limpeza-de-pele', 'Limpeza de pele', 'Pele em pausa', 'Limpeza de pele profunda', 'Um momento só seu. Agende sua limpeza de pele profunda e saia com a pele leve e luminosa.'],
  ['feed-ano-novo', 'Ano novo, pele nova', 'Ano novo, pele nova', '20% off em todos os faciais', 'Comece o ano cuidando de você: 20% off em todos os faciais até 31/01. Garanta o seu horário.'],
  ['feed-peeling', 'Peeling de diamante', 'Brilho renovado', 'Peeling de diamante com 15% off', 'Pele renovada, brilho imediato. Peeling de diamante com 15% off este mês.'],
  ['feed-depilacao-laser', 'Depilação a laser', 'Pele lisa o ano todo', 'Depilação a laser', 'Diga adeus à lâmina. Pacotes de depilação a laser com desconto.'],
  ['feed-dia-de-spa', 'Dia de spa', 'Seu dia de spa', 'Massagem relaxante · 60 min', 'Desacelere. Reserve sua massagem relaxante de 60 minutos.'],
]
const bannerArts: [string, string, number][] = [
  ['banner-ano-novo', 'Ano novo, pele nova', 9],
  ['banner-limpeza-de-pele', 'Limpeza de pele', 14],
  ['banner-depilacao', 'Depilação a laser', 20],
]

export function demoCampaigns(base: { campaigns: Record<string, unknown>[] } & Record<string, unknown>) {
  const pieces = base.campaigns[0].pieces as Piece[]
  const feed = pieces[0]
  const banner = pieces[3]
  const withImage = (piece: Piece, id: string, file: string, extra: Piece = {}) => ({
    ...piece,
    ...extra,
    id,
    creativeId: id,
    status: 'ready',
    issues: [],
    approval: 'approved',
    thumbUrl: `/demo-dev/${file}.webp`,
    imageUrl: `/demo-dev/${file}.webp`,
    downloadUrl: `/demo-dev/${file}.webp`,
  })
  const campaigns = feedArts.map(([file, title, headline, subtitle, caption], index) => {
    const related = bannerArts.find(([bannerFile]) => bannerFile.endsWith(file.replace('feed-', '').replace('depilacao-laser', 'depilacao')))
    return {
      ...base.campaigns[0],
      id: `demo-c${index}`,
      title,
      idea: '',
      caption,
      createdAt: new Date(Date.now() - index * 2 * DAY).toISOString(),
      pieces: [
        withImage(feed, `demo-p${index}`, file, {
          format: 'portrait',
          caption,
          content: { headline, subtitle, cta: 'Agende' },
        }),
        ...(related
          ? [
              withImage(banner, `demo-b${index}`, related[0], {
                format: 'banner',
                appBanner: 'approved',
                bannerUntil: iso(new Date(Date.now() + related[2] * DAY)),
                activeDays: 3,
                archived: false,
              }),
            ]
          : []),
      ],
    }
  })
  return { ...base, campaigns }
}

export function demoBanners(base: Record<string, unknown>) {
  return {
    ...base,
    banners: bannerArts.map(([file, title, days], index) => ({
      id: `demo-b${index}`,
      title,
      status: 'approved',
      endsOn: iso(new Date(Date.now() + days * DAY)),
      thumbUrl: `/demo-dev/${file}.webp`,
    })),
  }
}
