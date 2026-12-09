/** Marketing: tipos, rótulos, datas e modelos de legenda usados pelas abas. */
export type Post = {
  id: string
  title: string
  caption: string
  scheduledOn: string | null
  scheduledTime: string | null
  channels: string[]
  format: string
  status: string
  mediaItemId: string | null
  mediaUrl?: string | null
  variables?: Record<string, string>
  /** AI art that goes with the post. */
  creativeId?: string | null
  /** Internal notes of the team; never part of what is published. */
  notes?: string
  attachments?: Attachment[]
}

/** A photo from Mídia, a ready video or an AI art, in the order they are posted. */
export type Attachment = {
  kind: 'photo' | 'art' | 'video'
  id: string
  thumbUrl: string | null
  url: string
}

export const channels = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'google', label: 'Google' },
]
export const formats = [
  { id: 'post', label: 'Post' },
  { id: 'carousel', label: 'Carrossel' },
  { id: 'reels', label: 'Reels' },
  { id: 'stories', label: 'Stories' },
  { id: 'status', label: 'Status' },
]
export const formatLabel = (id: string) => formats.find((item) => item.id === id)?.label ?? 'Post'
export const channelLabel = (id: string) => channels.find((item) => item.id === id)?.label ?? id

export const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
export const atNoon = (date: string) => new Date(`${date}T12:00:00`)
export const addDays = (date: string, days: number) => {
  const value = atNoon(date)
  value.setDate(value.getDate() + days)
  return iso(value)
}
export const dayText = (date: string, options: Intl.DateTimeFormatOptions) =>
  atNoon(date).toLocaleDateString('pt-BR', options)
export const capitalize = (text: string) =>
  text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

export const blankPost = (today: string, patch: Partial<Post> = {}): Post => ({
  id: crypto.randomUUID(),
  title: '',
  caption: '',
  scheduledOn: today,
  scheduledTime: '18:00',
  channels: ['instagram'],
  format: 'post',
  status: 'planned',
  mediaItemId: null,
  ...patch,
})

/** Second Sunday of May, 4th Friday of November… */
function nthWeekday(year: number, month: number, weekday: number, nth: number) {
  const first = new Date(year, month, 1)
  const offset = (weekday - first.getDay() + 7) % 7
  return new Date(year, month, 1 + offset + (nth - 1) * 7)
}

export type Idea = { date?: string; title: string; caption: string }

/** Dates that sell for beauty spaces, in the next 75 days. */
export function upcomingDates(today: string, clinic: string, service: string): Idea[] {
  const now = atNoon(today)
  const list: Idea[] = []
  for (const year of [now.getFullYear(), now.getFullYear() + 1]) {
    const fixed: [number, number, string, string][] = [
      [
        0,
        1,
        'Ano novo, cuidado novo',
        `Ano novo pede um tempo para você. Comece ${year} se cuidando no ${clinic}. Agende pelo link da bio.`,
      ],
      [
        2,
        8,
        'Dia da Mulher',
        `Feliz Dia da Mulher! Hoje e sempre, você merece um momento só seu. Venha para o ${clinic}.`,
      ],
      [
        5,
        12,
        'Dia dos Namorados',
        `Dia dos Namorados chegando. Que tal se presentear (ou presentear alguém) com ${service}? Agende já.`,
      ],
      [
        8,
        15,
        'Dia do Cliente',
        `Hoje é Dia do Cliente e a gente só tem a agradecer. Obrigada por confiar no ${clinic}!`,
      ],
      [
        9,
        1,
        'Outubro Rosa',
        `Outubro Rosa: cuidar de você também é prevenção. Faça seus exames e conte com o ${clinic}.`,
      ],
      [
        10,
        1,
        'Novembro Azul',
        `Novembro Azul: cuidado também é para eles. Compartilhe com quem você ama.`,
      ],
      [
        11,
        24,
        'Véspera de Natal',
        `Natal chegando. Garanta seu horário no ${clinic} e aproveite as festas com calma.`,
      ],
      [
        11,
        31,
        'Réveillon',
        `Para virar o ano do seu jeito: últimos horários de ${year} no ${clinic}.`,
      ],
    ]
    for (const [month, day, title, caption] of fixed)
      list.push({ date: iso(new Date(year, month, day)), title, caption })
    list.push({
      date: iso(nthWeekday(year, 4, 0, 2)),
      title: 'Dia das Mães',
      caption: `Dia das Mães: presenteie com cuidado. Vale-presente de ${service} no ${clinic}. Fale com a gente.`,
    })
    list.push({
      date: iso(nthWeekday(year, 10, 5, 4)),
      title: 'Black Friday',
      caption: `Black Friday no ${clinic}: condições especiais só nesta semana. Garanta seu horário pelo link.`,
    })
  }
  const limit = addDays(today, 75)
  return list
    .filter((item) => item.date! >= today && item.date! <= limit)
    .sort((a, b) => a.date!.localeCompare(b.date!))
}

/** Ready captions that work for any kind of space (no promise about results or aftercare). */
export const quickIdeas = (clinic: string, service: string): Idea[] => [
  {
    title: 'Antes e depois',
    caption: `O antes e depois que a gente ama: ${service} aqui no ${clinic}. Quer o seu? Agende pelo link da bio.`,
  },
  {
    title: 'Bastidores do dia',
    caption: `Um pouco do nosso dia no ${clinic}. Cada detalhe pensado para você se sentir em casa.`,
  },
  {
    title: 'Dica de cuidado',
    caption: `Dica da casa: antes de marcar ${service}, conte para a gente o que você já fez e o que espera. Assim indicamos o melhor caminho.`,
  },
  {
    title: 'Depoimento de cliente',
    caption: `Nada melhor do que ouvir isso de vocês. Obrigada pela confiança! #${clinic.replace(/\s+/g, '')}`,
  },
  {
    title: 'Conheça a equipe',
    caption: `Prazer, somos o time do ${clinic}. Quem cuida de você todos os dias.`,
  },
  {
    title: 'Horários da semana',
    caption: `Agenda da semana aberta! Ainda temos horários para ${service}. Chame no WhatsApp ou agende pelo link.`,
  },
  {
    title: 'Pergunta frequente',
    caption: `Vocês sempre perguntam sobre ${service}. Mande sua dúvida nos comentários que a gente responde.`,
  },
]
