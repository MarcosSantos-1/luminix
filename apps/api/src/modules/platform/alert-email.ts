import { escapeHtml } from '../../shared/integrations/email/layout.js'
import type { OutgoingEmail } from '../../shared/integrations/email/mailer.js'

const tones = {
  goal: { color: '#7b2bff', eyebrow: 'Meta atingida 🎉' },
  opened: { color: '#ff3d5a', eyebrow: 'Alerta de saúde 🚨' },
  still: { color: '#ff8a00', eyebrow: 'Alerta ainda aberto ⚠️' },
  resolved: { color: '#12a46e', eyebrow: 'Voltou ao normal ✅' },
  support: { color: '#0a7bff', eyebrow: 'Suporte chamou você 💬' },
}

/** Internal e-mail of the Kommite panel (goals and health alerts). */
export function platformAlertEmail(input: {
  to: string
  kind: keyof typeof tones
  title: string
  detail: string
  /** The button: the Kommite panel unless another place fits better (a WhatsApp chat). */
  action?: { label: string; url: string }
}): OutgoingEmail {
  const action = input.action ?? {
    label: 'Abrir o painel',
    url: 'https://kommite.vercel.app/painel',
  }
  const tone = tones[input.kind]
  const subject = `[Kommite] ${tone.eyebrow.replace(/\s\S+$/u, '')}: ${input.title}`
  const html = `<!doctype html><html><body style="margin:0;background:#05060f;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#10132a;border-radius:24px;overflow:hidden">
<tr><td style="height:6px;background:linear-gradient(90deg,#0038ff,#00e5ff);background-color:#0047ff"></td></tr>
<tr><td style="padding:32px">
<div style="display:inline-block;padding:6px 14px;border-radius:999px;background:${tone.color};color:#fff;font-size:13px;font-weight:bold">${tone.eyebrow}</div>
<h1 style="color:#f4f6ff;font-size:24px;margin:20px 0 10px">${escapeHtml(input.title)}</h1>
<p style="color:#b7bce0;font-size:16px;line-height:1.6;margin:0 0 24px;white-space:pre-line">${escapeHtml(input.detail)}</p>
<a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#0a7bff;color:#fff;text-decoration:none;font-weight:bold">${escapeHtml(action.label)}</a>
<p style="color:#5d6390;font-size:12px;margin:28px 0 0">Painel interno da Kommite · Luminix</p>
</td></tr></table></td></tr></table></body></html>`
  return {
    to: input.to,
    tag: 'platform_alert',
    subject,
    html,
    text: `${tone.eyebrow}\n${input.title}\n${input.detail}\n${action.url}`,
  }
}
