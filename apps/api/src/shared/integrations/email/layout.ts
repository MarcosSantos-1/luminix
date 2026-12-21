import type { EmailIcon } from './icons.js'
import { emailLogo } from './logo.js'
import type { OutgoingEmail } from './mailer.js'

/**
 * Shared look of every Luminix e-mail. Table layout and inline styles because e-mail clients
 * ignore most CSS; images (logo, icons) are public files of
 * the site: some mail viewers do not draw attached images. Texts are passed already escaped where they contain markup.
 */
export const brand = {
  ink: '#371a29',
  muted: '#806c77',
  pink: '#ed1765',
  blush: '#ffe5ef',
  paper: '#fff7fa',
  line: '#efdce5',
  green: '#25d366',
}

/** "Luminix Agenda": the official API number that sends the schedule messages. */
export const agendaWhatsapp = '(11) 92820-7105'

/** Luminix support shown in e-mails to spaces (WhatsApp Business app, not the API). */
export const support = {
  whatsappLabel: '(11) 99170-3410',
  whatsappLink:
    'https://wa.me/5511991703410?text=Ol%C3%A1%2C%20preciso%20de%20ajuda%20com%20o%20Luminix',
  email: 'suporte@luminix.beauty',
  hours: 'Segunda a sábado, das 9h às 19h',
}

export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  )
}

export function firstName(name: string, fallback = 'Olá') {
  return name.trim().split(/\s+/)[0] || fallback
}

/** +5511987654321 → (11) 98765-4321; other formats untouched. */
export function brazilPhone(phone: string) {
  const digits = /^\+55(\d{2})(\d{4,5})(\d{4})$/.exec(phone)
  return digits ? `(${digits[1]}) ${digits[2]}-${digits[3]}` : phone
}

export function whatsappLink(phone: string, text?: string) {
  const number = phone.replace(/\D/g, '')
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

const assets = 'https://luminix.beauty/email'

const font = "font-family:Inter,'Helvetica Neue',Arial,sans-serif;"

export type EmailItem = {
  icon: EmailIcon
  /** Plain text (escaped here). */
  title: string
  /** Trusted HTML (escape user data before). */
  text: string
  link?: { label: string; href: string }
}

export type EmailBlock =
  | { kind: 'paragraphs'; html: string[] }
  | { kind: 'items'; heading?: string; items: EmailItem[] }
  | { kind: 'steps'; heading: string; steps: { title: string; text: string }[] }
  | {
      kind: 'highlight'
      icon: EmailIcon
      label: string
      value: string
      href?: string
      note?: string
    }
  | { kind: 'details'; rows: { label: string; value: string }[] }
  | { kind: 'whatsapp'; label: string; href: string; note?: string }
  | { kind: 'support' }
  | {
      /** A gift voucher drawn as a coupon: what it is in big letters, then until when. */
      kind: 'voucher'
      label: string
      /** "15% OFF", "R$ 20,00 OFF" or the service's name (plain text). */
      headline: string
      /** "de desconto em um atendimento" (plain text). */
      detail: string
      /** "Válido até 08/01/2027" (plain text). */
      expires: string
      /** The space's own words (plain text). */
      note?: string | null
    }

export type EmailContent = {
  preheader: string
  eyebrow: string
  title: string
  blocks: EmailBlock[]
  button?: { label: string; href: string }
  /** Show the "copy this address" fallback under the button (access links). */
  linkFallback?: boolean
  footnote: string
  /** Last line; defaults to Luminix's. */
  signature?: string
  /** Shown under the button (secondary details such as contacts). */
  afterButton?: EmailBlock[]
  /** A colored band at the top of the card with a big emoji (celebrations, gifts). */
  hero?: { emoji: string; caption: string }
}

function icon(name: EmailIcon, size = 40) {
  return `<img src="${assets}/icon-${name}.png" width="${size}" height="${size}" alt="" style="display:block;border:0;width:${size}px;height:${size}px;">`
}

function renderBlock(block: EmailBlock): string {
  switch (block.kind) {
    case 'paragraphs':
      return block.html
        .map(
          (text) =>
            `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${brand.ink};">${text}</p>`,
        )
        .join('')
    case 'items':
      return `${block.heading ? `<p style="margin:8px 0 12px;font-size:13px;letter-spacing:1.2px;text-transform:uppercase;font-weight:700;color:${brand.muted};">${escapeHtml(block.heading)}</p>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;">
${block.items
  .map(
    (item) => `<tr>
  <td width="52" valign="top" style="padding:0 12px 16px 0;">${icon(item.icon)}</td>
  <td valign="top" style="padding:0 0 16px;">
    <p style="margin:0 0 2px;font-size:15px;line-height:22px;font-weight:700;color:${brand.ink};">${escapeHtml(item.title)}</p>
    <p style="margin:0;font-size:14px;line-height:21px;color:${brand.muted};">${item.text}${item.link ? ` <a href="${escapeHtml(item.link.href)}" style="color:${brand.pink};font-weight:700;text-decoration:none;">${escapeHtml(item.link.label)}&nbsp;→</a>` : ''}</p>
  </td>
</tr>`,
  )
  .join('')}
</table>`
    case 'steps':
      return `<p style="margin:8px 0 12px;font-size:13px;letter-spacing:1.2px;text-transform:uppercase;font-weight:700;color:${brand.muted};">${escapeHtml(block.heading)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;">
${block.steps
  .map(
    (step, index) => `<tr>
  <td width="40" valign="top" style="padding:0 12px 14px 0;">
    <div style="width:28px;height:28px;border-radius:14px;background:${brand.pink};color:#ffffff;font-size:14px;line-height:28px;font-weight:800;text-align:center;">${index + 1}</div>
  </td>
  <td valign="top" style="padding:3px 0 14px;">
    <p style="margin:0 0 2px;font-size:15px;line-height:22px;font-weight:700;color:${brand.ink};">${escapeHtml(step.title)}</p>
    <p style="margin:0;font-size:14px;line-height:21px;color:${brand.muted};">${step.text}</p>
  </td>
</tr>`,
  )
  .join('')}
</table>`
    case 'highlight':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;background:${brand.paper};border:1px solid ${brand.line};border-radius:16px;">
<tr>
  <td width="56" valign="top" style="padding:16px 0 16px 14px;">${icon(block.icon)}</td>
  <td valign="top" style="padding:16px 14px;">
    <p style="margin:0 0 2px;font-size:12px;letter-spacing:1.2px;text-transform:uppercase;font-weight:700;color:${brand.muted};">${escapeHtml(block.label)}</p>
    <p style="margin:0;font-size:16px;line-height:23px;font-weight:800;overflow-wrap:anywhere;word-break:break-word;">${block.href ? `<a href="${escapeHtml(block.href)}" style="color:${brand.pink};text-decoration:none;">${escapeHtml(block.value)}</a>` : `<span style="color:${brand.ink};">${escapeHtml(block.value)}</span>`}</p>
    ${block.note ? `<p style="margin:6px 0 0;font-size:13px;line-height:19px;color:${brand.muted};">${block.note}</p>` : ''}
  </td>
</tr>
</table>`
    case 'details':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border:1px solid ${brand.line};border-radius:16px;">
${block.rows
  .map(
    (row, index) => `<tr>
  <td style="padding:12px 16px;${index ? `border-top:1px solid ${brand.line};` : ''}font-size:13px;color:${brand.muted};width:38%;">${escapeHtml(row.label)}</td>
  <td style="padding:12px 16px;${index ? `border-top:1px solid ${brand.line};` : ''}font-size:15px;font-weight:700;color:${brand.ink};">${escapeHtml(row.value)}</td>
</tr>`,
  )
  .join('')}
</table>`
    case 'whatsapp':
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;"><tr>
  <td style="border-radius:12px;background:${brand.green};">
    <a href="${escapeHtml(block.href)}" style="display:inline-block;padding:12px 20px 12px 14px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">
      <img src="${assets}/icon-whatsapp.png" width="24" height="24" alt="" style="display:inline-block;vertical-align:middle;border:0;width:24px;height:24px;border-radius:6px;margin-right:8px;">${escapeHtml(block.label)}
    </a>
  </td>
</tr></table>${block.note ? `<p style="margin:-8px 0 20px;font-size:13px;line-height:19px;color:${brand.muted};">${block.note}</p>` : ''}`
    case 'voucher':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;">
<tr><td bgcolor="${brand.pink}" style="background:${brand.pink};background-image:linear-gradient(135deg,#ff4f8b 0%,${brand.pink} 55%,#b80d4d 100%);border-radius:20px;padding:6px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px dashed #ffffff99;border-radius:16px;">
    <tr><td align="center" style="padding:22px 18px 6px;">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;text-transform:uppercase;font-weight:800;color:#ffe5ef;">${escapeHtml(block.label)}</p>
      <p style="margin:0;font-size:40px;line-height:44px;font-weight:900;letter-spacing:-1px;color:#ffffff;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(block.headline)}</p>
      <p style="margin:6px 0 0;font-size:16px;line-height:22px;font-weight:600;color:#ffffff;">${escapeHtml(block.detail)}</p>
    </td></tr>
    <tr><td align="center" style="padding:14px 18px 20px;">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="background:#ffffff;border-radius:999px;padding:8px 16px;font-size:13px;font-weight:800;color:${brand.pink};">${escapeHtml(block.expires)}</td>
      </tr></table>
      ${block.note ? `<p style="margin:14px 0 0;font-size:14px;line-height:21px;font-style:italic;color:#ffffff;">“${escapeHtml(block.note)}”</p>` : ''}
    </td></tr>
  </table>
</td></tr>
</table>`
    case 'support':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 4px;background:${brand.blush};border-radius:16px;">
<tr><td style="padding:18px 18px 4px;">
  <p style="margin:0 0 4px;font-size:15px;font-weight:800;color:${brand.ink};">Precisa de ajuda? A gente responde.</p>
  <p style="margin:0 0 14px;font-size:13px;line-height:19px;color:${brand.muted};">${escapeHtml(support.hours)} · <a href="mailto:${support.email}" style="color:${brand.pink};text-decoration:none;">${support.email}</a></p>
</td></tr>
<tr><td style="padding:0 18px 18px;">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="border-radius:12px;background:${brand.green};">
      <a href="${support.whatsappLink}" style="display:inline-block;padding:10px 18px 10px 12px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">
        <img src="${assets}/icon-whatsapp.png" width="22" height="22" alt="" style="display:inline-block;vertical-align:middle;border:0;width:22px;height:22px;border-radius:6px;margin-right:8px;">WhatsApp ${escapeHtml(support.whatsappLabel)}
      </a>
    </td>
  </tr></table>
</td></tr>
</table>`
  }
}

/** The HTML of one e-mail. */
export function renderEmail(content: EmailContent): Pick<OutgoingEmail, 'html'> {
  const button = content.button
  const link = button ? escapeHtml(button.href) : ''
  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${escapeHtml(content.title.replace(/<[^>]+>/g, ''))}</title>
</head>
<body style="margin:0;padding:0;background:${brand.paper};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${brand.paper};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
    <tr><td style="padding:0 0 20px;">
      <img src="${assets}/${emailLogo.filename}" width="${emailLogo.width}" height="${emailLogo.height}" alt="Luminix" style="display:block;border:0;width:${emailLogo.width}px;height:${emailLogo.height}px;">
    </td></tr>
    <tr><td style="background:#ffffff;border:1px solid ${brand.line};border-radius:20px;overflow:hidden;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td width="68%" style="height:8px;background:${brand.pink};font-size:0;line-height:0;">&nbsp;</td>
          <td width="12%" style="height:8px;background:${brand.ink};font-size:0;line-height:0;">&nbsp;</td>
          <td width="20%" style="height:8px;background:${brand.blush};font-size:0;line-height:0;">&nbsp;</td>
        </tr>
      </table>
      ${
        content.hero
          ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td align="center" bgcolor="${brand.blush}" style="background:${brand.blush};background-image:linear-gradient(180deg,${brand.blush} 0%,#fff7fa 100%);padding:30px 24px 18px;${font}">
          <p style="margin:0;font-size:56px;line-height:64px;">${content.hero.emoji}</p>
          <p style="margin:6px 0 0;font-size:13px;letter-spacing:2px;text-transform:uppercase;font-weight:800;color:${brand.pink};">${escapeHtml(content.hero.caption)}</p>
        </td></tr>
      </table>`
          : ''
      }
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="padding:28px 24px 8px;${font}">
          <p style="margin:0 0 10px;font-size:12px;letter-spacing:1.6px;text-transform:uppercase;font-weight:700;color:${brand.pink};">${content.eyebrow}</p>
          <h1 style="margin:0 0 20px;font-size:28px;line-height:34px;font-weight:800;letter-spacing:-0.5px;color:${brand.ink};">${content.title}</h1>
          ${content.blocks.map(renderBlock).join('\n')}
        </td></tr>
        ${
          button
            ? `<tr><td style="padding:8px 24px ${content.linkFallback ? '28px' : '32px'};${font}">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="border-radius:12px;background:${brand.ink};">
              <a href="${link}" style="display:inline-block;padding:15px 28px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(button.label)}</a>
            </td>
          </tr></table>
        </td></tr>`
            : '<tr><td style="padding:0 0 16px;"></td></tr>'
        }
        ${
          content.afterButton?.length
            ? `<tr><td style="padding:0 24px 16px;${font}">${content.afterButton.map(renderBlock).join('\n')}</td></tr>`
            : ''
        }
        ${
          button && content.linkFallback
            ? `<tr><td style="padding:0 24px 32px;${font}">
          <p style="margin:0 0 8px;font-size:13px;line-height:20px;color:${brand.muted};">Se o botão não abrir, copie este endereço no navegador:</p>
          <p style="margin:0;font-size:12px;line-height:18px;word-break:break-all;"><a href="${link}" style="color:${brand.pink};">${link}</a></p>
        </td></tr>`
            : ''
        }
      </table>
    </td></tr>
    <tr><td style="padding:20px 8px 0;${font}">
      <p style="margin:0 0 6px;font-size:12px;line-height:18px;color:${brand.muted};">${content.footnote}</p>
      <p style="margin:0;font-size:12px;line-height:18px;color:${brand.muted};">${content.signature ?? 'Luminix · gestão para espaços de beleza e bem-estar'}</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`
  return { html }
}
