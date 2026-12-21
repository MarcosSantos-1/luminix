import {
  brazilPhone,
  escapeHtml,
  firstName,
  renderEmail,
  whatsappLink,
  type EmailBlock,
  type EmailItem,
} from './layout.js'
import type { OutgoingEmail } from './mailer.js'

/**
 * E-mails a space sends to its clients. They go out with the space's name as sender and replies
 * reach the space's contact e-mail; Luminix only signs the footer.
 */
export type ClinicContact = {
  clinicName: string
  /** Public page, or null when the site is off. */
  siteUrl: string | null
  /** Code typed in the Luminix app. */
  appCode: string | null
  /** E.164 (+55…). */
  whatsapp: string | null
  /** One line, only when the space publishes its address. */
  address: string | null
  /** Replies go here. */
  replyTo: string | null
}

const footer = 'Enviado pelo Luminix em nome do espaço.'

function fromClinic(contact: ClinicContact) {
  return { fromName: contact.clinicName, ...(contact.replyTo ? { replyTo: contact.replyTo } : {}) }
}

function contactItems(contact: ClinicContact, whatsappText: string): EmailItem[] {
  return [
    ...(contact.siteUrl
      ? [
          {
            icon: 'calendar' as const,
            title: 'Agende pelo site',
            text: 'Escolha o serviço, o profissional e o horário que ficar melhor para você.',
            link: { label: 'Abrir o site', href: contact.siteUrl },
          },
        ]
      : []),
    ...(contact.appCode
      ? [
          {
            icon: 'app' as const,
            title: `No app Luminix, use o código ${contact.appCode}`,
            text: 'Acompanhe seus horários, remarque e receba lembretes no celular.',
          },
        ]
      : []),
    ...(contact.whatsapp
      ? [
          {
            icon: 'chat' as const,
            title: `WhatsApp ${brazilPhone(contact.whatsapp)}`,
            text: 'Dúvidas, remarcações ou um recado rápido.',
            link: { label: 'Chamar', href: whatsappLink(contact.whatsapp, whatsappText) },
          },
        ]
      : []),
    ...(contact.address
      ? [{ icon: 'place' as const, title: 'Onde estamos', text: escapeHtml(contact.address) }]
      : []),
  ]
}

function contactText(contact: ClinicContact) {
  return [
    ...(contact.siteUrl ? [`Site: ${contact.siteUrl}`] : []),
    ...(contact.appCode ? [`Código no app Luminix: ${contact.appCode}`] : []),
    ...(contact.whatsapp ? [`WhatsApp: ${brazilPhone(contact.whatsapp)}`] : []),
    ...(contact.address ? [`Endereço: ${contact.address}`] : []),
  ]
}

/** Sent when the space registers a client with an e-mail. */
export function clientWelcomeEmail(input: { to: string; clientName: string } & ClinicContact) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  const items = contactItems(input, `Olá! Sou ${first}, cliente do ${input.clinicName}.`)
  const blocks: EmailBlock[] = [
    {
      kind: 'paragraphs',
      html: [
        `Que bom ter você com a gente! Seu cadastro no <strong>${clinic}</strong> está feito, e daqui pra frente fica mais fácil agendar e acompanhar seus cuidados.`,
      ],
    },
    ...(items.length
      ? [{ kind: 'items' as const, heading: 'Por onde falar com a gente', items }]
      : []),
  ]
  return {
    to: input.to,
    tag: 'client_welcome',
    subject: `Boas-vindas ao ${input.clinicName}, ${first}!`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: `Seu cadastro no ${input.clinicName} está feito. Veja como agendar.`,
      eyebrow: escapeHtml(input.clinicName),
      title: `Boas-vindas, ${escapeHtml(first)}!`,
      blocks,
      ...(input.siteUrl ? { button: { label: 'Agendar um horário', href: input.siteUrl } } : {}),
      footnote: `Você recebeu este e-mail porque foi cadastrada como cliente do ${clinic}. Se não reconhece este cadastro, responda este e-mail.`,
      signature: footer,
    }),
    text: [
      `Boas-vindas, ${first}!`,
      '',
      `Seu cadastro no ${input.clinicName} está feito.`,
      ...contactText(input),
    ].join('\n'),
  } satisfies OutgoingEmail
}

type Appointment = {
  to: string
  clientName: string
  serviceName: string
  professionalName: string | null
  /** Already formatted for the reader, e.g. "sexta, 27 de novembro". */
  dateLabel: string
  /** "14:30". */
  timeLabel: string
  /** Shown as given ("R$ 120,00"), or null to hide. */
  priceLabel: string | null
} & ClinicContact

function appointmentRows(input: Appointment) {
  return [
    { label: 'Serviço', value: input.serviceName },
    { label: 'Quando', value: `${input.dateLabel}, às ${input.timeLabel}` },
    ...(input.professionalName ? [{ label: 'Com', value: input.professionalName }] : []),
    ...(input.priceLabel ? [{ label: 'Valor', value: input.priceLabel }] : []),
    ...(input.address ? [{ label: 'Onde', value: input.address }] : []),
  ]
}

/** After booking (by the space or by the client). Ready to wire to the booking routes. */
export function appointmentConfirmedEmail(input: Appointment) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  return {
    to: input.to,
    tag: 'appointment_confirmed',
    subject: `Horário confirmado: ${input.serviceName}, ${input.dateLabel} às ${input.timeLabel}`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: `${input.serviceName} no ${input.clinicName}, ${input.dateLabel} às ${input.timeLabel}.`,
      eyebrow: 'Horário confirmado',
      title: `Te esperamos, ${escapeHtml(first)}!`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [`Seu horário no <strong>${clinic}</strong> está reservado.`],
        },
        { kind: 'details', rows: appointmentRows(input) },
        ...(input.whatsapp
          ? [
              {
                kind: 'whatsapp' as const,
                label: 'Precisa remarcar? Chame no WhatsApp',
                href: whatsappLink(
                  input.whatsapp,
                  `Olá! Preciso falar sobre o meu horário de ${input.dateLabel} às ${input.timeLabel}.`,
                ),
                note: 'Avise com antecedência: assim o horário fica livre para outra cliente.',
              },
            ]
          : []),
      ],
      ...(input.siteUrl ? { button: { label: 'Ver no site', href: input.siteUrl } } : {}),
      footnote: `Você recebeu este e-mail porque tem um horário marcado no ${clinic}.`,
      signature: footer,
    }),
    text: [
      `Te esperamos, ${first}!`,
      '',
      ...appointmentRows(input).map((row) => `${row.label}: ${row.value}`),
      '',
      ...contactText(input),
    ].join('\n'),
  } satisfies OutgoingEmail
}

/** The team asks the client to confirm (ADR-038): one button to the link page, no login. */
export function appointmentLinkEmail(input: Appointment & { linkUrl: string }) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  return {
    to: input.to,
    tag: 'appointment_link',
    subject: `Confirme seu horário: ${input.serviceName}, ${input.dateLabel} às ${input.timeLabel}`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: `Um toque para confirmar seu horário no ${input.clinicName}.`,
      eyebrow: 'Confirme seu horário',
      title: `Oi, ${escapeHtml(first)}! Tudo certo para o seu horário?`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `O <strong>${clinic}</strong> reservou este horário para você. Confirme ou avise se precisar mudar.`,
          ],
        },
        { kind: 'details', rows: appointmentRows(input) },
      ],
      button: { label: 'Confirmar ou remarcar', href: input.linkUrl },
      footnote: `Não marcou nada no ${clinic}? Abra o link e toque em "Não sou eu".`,
      signature: footer,
    }),
    text: [
      `Oi, ${first}! Tudo certo para o seu horário?`,
      '',
      ...appointmentRows(input).map((row) => `${row.label}: ${row.value}`),
      '',
      `Confirme ou remarque: ${input.linkUrl}`,
      '',
      ...contactText(input),
    ].join('\n'),
  } satisfies OutgoingEmail
}

/** The day before. Needs a scheduled job to send it; the template is ready. */
export function appointmentReminderEmail(input: Appointment) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  return {
    to: input.to,
    tag: 'appointment_reminder',
    subject: `Lembrete: amanhã às ${input.timeLabel} no ${input.clinicName}`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: `${input.serviceName} amanhã às ${input.timeLabel}.`,
      eyebrow: 'Lembrete',
      title: `${escapeHtml(first)}, até amanhã!`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [`Passando para lembrar do seu horário no <strong>${clinic}</strong>.`],
        },
        { kind: 'details', rows: appointmentRows(input) },
        {
          kind: 'items',
          items: [
            {
              icon: 'clock',
              title: 'Chegue uns minutinhos antes',
              text: 'Assim dá tempo de se acomodar e o atendimento começa no horário.',
            },
          ],
        },
        ...(input.whatsapp
          ? [
              {
                kind: 'whatsapp' as const,
                label: 'Não vai conseguir? Avise no WhatsApp',
                href: whatsappLink(
                  input.whatsapp,
                  `Olá! Não vou conseguir ir amanhã às ${input.timeLabel}.`,
                ),
              },
            ]
          : []),
      ],
      footnote: `Você recebeu este lembrete porque tem um horário marcado no ${clinic}.`,
      signature: footer,
    }),
    text: [
      `${first}, até amanhã!`,
      '',
      ...appointmentRows(input).map((row) => `${row.label}: ${row.value}`),
    ].join('\n'),
  } satisfies OutgoingEmail
}

/** A voucher as the e-mails draw it (same shape the automatic vouchers and the panel give). */
export type EmailVoucher = {
  type: 'percent' | 'fixed' | 'service'
  value: number
  /** YYYY-MM-DD. */
  expiresOn: string
  serviceName?: string | null
  /** The space's own words. */
  note?: string | null
}

const brl = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)

/** "08/01/2027". */
function dayLabel(date: string) {
  return date.slice(0, 10).split('-').reverse().join('/')
}

/** The coupon block and the same words for the plain-text version. */
function voucherParts(voucher: EmailVoucher, label: string) {
  const service = voucher.type === 'service'
  const headline = service
    ? voucher.serviceName?.trim() || 'Um serviço'
    : voucher.type === 'percent'
      ? `${voucher.value}% OFF`
      : `${brl(voucher.value)} OFF`
  const detail = service ? 'grátis para você' : 'em um atendimento'
  const expires = `Válido até ${dayLabel(voucher.expiresOn)}`
  const note = voucher.note?.trim() || null
  const block: EmailBlock = { kind: 'voucher', label, headline, detail, expires, note }
  const text = [`${label}: ${headline} ${detail}. ${expires}.`, ...(note ? [note] : [])]
  return { block, text, headline, detail }
}

/** How to use a voucher: booking online picks it at the end; anywhere else, just mention it. */
function voucherSteps(contact: ClinicContact): EmailBlock {
  const online = Boolean(contact.siteUrl || contact.appCode)
  return {
    kind: 'steps',
    heading: 'Como usar',
    steps: [
      online
        ? {
            title: 'Agende pelo site ou pelo app Luminix',
            text: 'Na hora de confirmar o horário, escolha o voucher. O desconto entra sozinho.',
          }
        : {
            title: 'Agende com o espaço',
            text: 'Pelo WhatsApp ou como você já costuma marcar.',
          },
      {
        title: 'Marcando de outro jeito?',
        text: 'É só avisar que você tem um voucher. Ele já está no seu cadastro.',
      },
    ],
  }
}

/** "Sentimos sua falta", with the voucher when the space gives one. */
export function clientWinbackEmail(
  input: { to: string; clientName: string; voucher: EmailVoucher | null } & ClinicContact,
) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  const gift = input.voucher ? voucherParts(input.voucher, 'Presente para a sua volta') : null
  const items = contactItems(input, `Olá! Sou ${first}, quero marcar um horário.`)
  return {
    to: input.to,
    tag: 'client_winback' as const,
    subject: gift
      ? `${first}, um presente para você voltar ao ${input.clinicName} 💗`
      : `Saudade de você, ${first} 💗`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: gift
        ? `${gift.headline} ${gift.detail}. Faz tempo que a gente não se vê!`
        : `Faz um tempo que o ${input.clinicName} não vê você.`,
      hero: { emoji: '💗', caption: 'Que saudade' },
      eyebrow: clinic,
      title: `Faz tempo, ${escapeHtml(first)}!`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `Sentimos sua falta aqui no <strong>${clinic}</strong>. Que tal reservar um tempinho só para você?`,
          ],
        },
        ...(gift ? [gift.block, voucherSteps(input)] : []),
      ],
      afterButton: items.length
        ? [{ kind: 'items' as const, heading: 'Fale com a gente', items }]
        : [],
      ...(input.siteUrl
        ? {
            button: {
              label: gift ? 'Agendar e usar meu presente' : 'Agendar meu horário',
              href: input.siteUrl,
            },
          }
        : {}),
      footnote: `Você recebeu este e-mail porque aceitou receber novidades do ${clinic}.`,
      signature: footer,
    }),
    text: [
      `Faz tempo, ${first}!`,
      '',
      `Sentimos sua falta aqui no ${input.clinicName}. Que tal marcar um horário?`,
      ...(gift ? ['', ...gift.text] : []),
      ...(input.siteUrl ? ['', `Agende: ${input.siteUrl}`] : []),
      ...contactText(input),
    ].join('\n'),
  } satisfies OutgoingEmail
}

/** Birthday greeting for clients who accepted messages, with the space's gift and voucher. */
export function clientBirthdayEmail(
  input: {
    to: string
    clientName: string
    /** What the space wrote as its birthday gift, if anything. */
    gift: string | null
    voucher: EmailVoucher | null
  } & ClinicContact,
) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  const coupon = input.voucher ? voucherParts(input.voucher, 'Presente de aniversário') : null
  const gift = input.gift?.trim() || null
  const items = contactItems(input, `Olá! Sou ${first}, quero marcar um horário.`)
  return {
    to: input.to,
    tag: 'client_birthday',
    subject: `Feliz aniversário, ${first}! 🎉`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: coupon
        ? `O ${input.clinicName} tem um presente para você: ${coupon.headline} ${coupon.detail}.`
        : `O ${input.clinicName} preparou um carinho para o seu dia.`,
      hero: { emoji: '🎂', caption: 'Hoje é o seu dia' },
      eyebrow: clinic,
      title: `Feliz aniversário, ${escapeHtml(first)}!`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `Todo mundo aqui no <strong>${clinic}</strong> deseja um novo ano cheio de saúde, alegria e muitos momentos de autocuidado.`,
          ],
        },
        ...(gift
          ? [
              {
                kind: 'highlight' as const,
                icon: 'heart' as const,
                label: 'Um carinho do espaço',
                value: gift,
              },
            ]
          : []),
        ...(coupon ? [coupon.block, voucherSteps(input)] : []),
      ],
      afterButton: items.length
        ? [{ kind: 'items' as const, heading: 'Fale com a gente', items }]
        : [],
      ...(input.siteUrl
        ? {
            button: {
              label: coupon ? 'Agendar e usar meu presente' : 'Agendar meu momento',
              href: input.siteUrl,
            },
          }
        : {}),
      footnote: `Você recebeu este e-mail porque aceitou receber novidades do ${clinic}.`,
      signature: footer,
    }),
    text: [
      `Feliz aniversário, ${first}!`,
      '',
      `Todo mundo aqui no ${input.clinicName} deseja um ano cheio de saúde, alegria e autocuidado.`,
      ...(gift ? ['', gift] : []),
      ...(coupon ? ['', ...coupon.text] : []),
      ...(input.siteUrl ? ['', `Agende: ${input.siteUrl}`] : []),
      ...contactText(input),
    ].join('\n'),
  } satisfies OutgoingEmail
}

/** A voucher the space gave by hand, in the panel. */
export function clientVoucherEmail(
  input: ClinicContact & {
    to: string
    clientName: string
    type: 'fixed' | 'percent' | 'service'
    value: number
    expiresOn: string
    /** "Serviço grátis": the service it pays for. */
    serviceName?: string | null
    /** The space's own words. */
    note?: string | null
  },
): OutgoingEmail {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  const coupon = voucherParts(input, 'Seu voucher')
  const items = contactItems(input, `Olá! Sou ${first}, quero usar meu voucher.`)
  return {
    to: input.to,
    tag: 'client_voucher',
    subject:
      input.type === 'service'
        ? `${first}, você ganhou ${coupon.headline} grátis 🎁`
        : `${first}, você ganhou ${coupon.headline} no ${input.clinicName} 🎁`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: `${coupon.headline} ${coupon.detail}. Válido até ${dayLabel(input.expiresOn)}.`,
      hero: { emoji: '🎁', caption: 'Um presente para você' },
      eyebrow: clinic,
      title: `${escapeHtml(first)}, você ganhou um voucher!`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `O <strong>${clinic}</strong> preparou um mimo especial para o seu próximo horário.`,
          ],
        },
        coupon.block,
        voucherSteps(input),
      ],
      afterButton: items.length
        ? [{ kind: 'items' as const, heading: 'Fale com a gente', items }]
        : [],
      ...(input.siteUrl
        ? { button: { label: 'Agendar e usar meu voucher', href: input.siteUrl } }
        : {}),
      footnote: `Você recebeu este e-mail porque é cliente do ${clinic}.`,
      signature: footer,
    }),
    text: [
      `${first}, você ganhou um voucher!`,
      '',
      `O ${input.clinicName} preparou um mimo especial para o seu próximo horário.`,
      '',
      ...coupon.text,
      ...(input.siteUrl ? ['', `Agende: ${input.siteUrl}`] : []),
      ...contactText(input),
    ].join('\n'),
  }
}

/**
 * The space changed its agenda (hours, closed day, exclusive rental day) and the client's
 * time no longer exists. Sent after the manager confirms the list of affected clients.
 */
/** What happens to what was paid; null when nothing was. `keptCents` stays with the space. */
export function moneyLine(
  money: { via: 'app' | 'pix' | null; paidCents: number } | null,
  keptCents: number,
) {
  if (!money?.via || money.paidCents <= 0) return null
  const brl = (cents: number) =>
    (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const back = Math.max(0, money.paidCents - keptCents)
  if (back === 0)
    return `Não há estorno: pela regra do espaço, os ${brl(money.paidCents)} pagos ficam com ele.`
  const how =
    money.via === 'app'
      ? 'O estorno é feito pelo Luminix: no Pix volta na hora; no cartão, em alguns dias.'
      : 'O espaço faz a devolução por Pix.'
  return keptCents > 0
    ? `Você recebe de volta ${brl(back)} dos ${brl(money.paidCents)} pagos; o espaço fica com ${brl(keptCents)}. ${how}`
    : `Você recebe de volta os ${brl(back)} pagos. ${how}`
}

export function appointmentNoShowEmail(input: Appointment & { money: string | null }) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  const rows = appointmentRows(input).filter((row) => row.label !== 'Valor')
  return {
    to: input.to,
    tag: 'appointment_no_show',
    subject: `Falta registrada: ${input.serviceName}, ${input.dateLabel} às ${input.timeLabel}`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: `O ${input.clinicName} registrou que você não compareceu.`,
      eyebrow: 'Atendimento não realizado',
      title: `${escapeHtml(first)}, sentimos sua falta`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `O <strong>${clinic}</strong> registrou que você não compareceu a este horário.`,
            ...(input.money ? [`<strong>${escapeHtml(input.money)}</strong>`] : []),
            'Se foi um engano ou aconteceu um imprevisto, fale com o espaço.',
          ],
        },
        { kind: 'details', rows },
        ...(input.whatsapp
          ? [
              {
                kind: 'whatsapp' as const,
                label: 'Falar com o espaço',
                href: whatsappLink(
                  input.whatsapp,
                  `Olá! Sobre meu horário de ${input.dateLabel} às ${input.timeLabel}:`,
                ),
              },
            ]
          : []),
      ],
      ...(input.siteUrl ? { button: { label: 'Escolher novo horário', href: input.siteUrl } } : {}),
      footnote: `Você recebeu este e-mail porque tinha um horário marcado no ${clinic}.`,
      signature: footer,
    }),
    text: [
      `${first}, o ${input.clinicName} registrou que você não compareceu.`,
      '',
      ...rows.map((row) => `${row.label}: ${row.value}`),
      ...(input.money ? ['', input.money] : []),
      '',
      ...contactText(input),
    ].join('\n'),
  } satisfies OutgoingEmail
}

export function appointmentCanceledBySpaceEmail(
  input: Appointment & { reason: string | null; byClient?: boolean; money?: string | null },
) {
  const first = firstName(input.clientName)
  const clinic = escapeHtml(input.clinicName)
  const rows = [
    ...appointmentRows(input).filter((row) => row.label !== 'Valor'),
    ...(input.reason ? [{ label: 'Motivo', value: input.reason }] : []),
  ]
  return {
    to: input.to,
    tag: 'appointment_canceled_by_space',
    subject: `Horário cancelado: ${input.serviceName}, ${input.dateLabel} às ${input.timeLabel}`,
    ...fromClinic(input),
    ...renderEmail({
      preheader: input.byClient
        ? `Seu horário de ${input.dateLabel} foi cancelado a seu pedido.`
        : `O ${input.clinicName} precisou cancelar seu horário de ${input.dateLabel}.`,
      eyebrow: 'Horário cancelado',
      title: input.byClient
        ? `${escapeHtml(first)}, horário cancelado`
        : `${escapeHtml(first)}, precisamos remarcar`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            input.byClient
              ? `O <strong>${clinic}</strong> cancelou o horário a seu pedido.`
              : `O <strong>${clinic}</strong> mudou a agenda e precisou cancelar o seu horário. Pedimos desculpas pelo transtorno.`,
            ...(input.money ? [`<strong>${escapeHtml(input.money)}</strong>`] : []),
            'Escolha um novo horário quando ficar bom para você.',
          ],
        },
        { kind: 'details', rows },
        ...(input.whatsapp
          ? [
              {
                kind: 'whatsapp' as const,
                label: 'Remarcar pelo WhatsApp',
                href: whatsappLink(
                  input.whatsapp,
                  `Olá! Meu horário de ${input.dateLabel} às ${input.timeLabel} foi cancelado. Quero remarcar.`,
                ),
              },
            ]
          : []),
      ],
      ...(input.siteUrl ? { button: { label: 'Escolher novo horário', href: input.siteUrl } } : {}),
      footnote: `Você recebeu este e-mail porque tinha um horário marcado no ${clinic}.`,
      signature: footer,
    }),
    text: [
      input.byClient ? `${first}, horário cancelado.` : `${first}, precisamos remarcar.`,
      '',
      input.byClient
        ? `O ${input.clinicName} cancelou o horário a seu pedido.`
        : `O ${input.clinicName} mudou a agenda e precisou cancelar o seu horário.`,
      ...(input.money ? ['', input.money] : []),
      ...rows.map((row) => `${row.label}: ${row.value}`),
      '',
      ...contactText(input),
    ].join('\n'),
  } satisfies OutgoingEmail
}
