import {
  accessRecoveryEmail,
  passwordResetEmail,
  staffInviteEmail,
} from '../../shared/integrations/email/access-email.js'
import {
  appointmentCanceledBySpaceEmail,
  appointmentConfirmedEmail,
  appointmentLinkEmail,
  appointmentNoShowEmail,
  appointmentReminderEmail,
  clientBirthdayEmail,
  clientVoucherEmail,
  clientWelcomeEmail,
  clientWinbackEmail,
} from '../../shared/integrations/email/client-emails.js'
import { clinicWelcomeEmail } from '../../shared/integrations/email/clinic-emails.js'
import type { OutgoingEmail } from '../../shared/integrations/email/mailer.js'
import { platformAlertEmail } from './alert-email.js'

// Sample data only: renders the real templates so the Kommite panel shows what is sent today.
const contact = {
  clinicName: 'Studio Lumière',
  siteUrl: 'https://luminix.beauty/c/studio-lumiere',
  appCode: 'LUMI42',
  whatsapp: '+5511987654321',
  address: 'Rua das Flores, 120 · São Paulo - SP',
  replyTo: 'contato@studiolumiere.com',
}
const appointment = {
  to: 'ana@example.com',
  clientName: 'Ana Paula',
  serviceName: 'Corte feminino',
  professionalName: 'Joana Lima',
  dateLabel: 'sexta, 27 de novembro',
  timeLabel: '14:30',
  priceLabel: 'R$ 120,00',
  ...contact,
}

type Sample = {
  key: string
  label: string
  audience: 'Espaço' | 'Equipe' | 'Cliente' | 'Kommite'
  trigger: string
  email: OutgoingEmail
}

export function emailSamples(): Sample[] {
  return [
    {
      key: 'clinic_welcome',
      label: 'Boas-vindas ao espaço',
      audience: 'Espaço',
      trigger: 'Ao concluir o onboarding',
      email: clinicWelcomeEmail({
        to: 'maria@example.com',
        ownerName: 'Maria Aparecida',
        clinicName: contact.clinicName,
        siteUrl: contact.siteUrl,
        appCode: contact.appCode,
        panelUrl: 'https://app.luminix.beauty/c/LUMI42',
      }),
    },
    {
      key: 'staff_invite',
      label: 'Convite da equipe',
      audience: 'Equipe',
      trigger: 'Ao convidar um profissional',
      email: staffInviteEmail({
        to: 'carla@example.com',
        name: 'Carla Souza',
        clinicName: contact.clinicName,
        role: 'team',
        link: 'https://app.luminix.beauty/login?acesso=link',
      }),
    },
    {
      key: 'password_reset',
      label: 'Nova senha',
      audience: 'Equipe',
      trigger: 'Pedido de troca de senha',
      email: passwordResetEmail({
        to: 'carla@example.com',
        name: 'Carla Souza',
        link: 'https://app.luminix.beauty/senha',
        area: 'gestao',
      }),
    },
    {
      key: 'access_recovery',
      label: 'Acesso recuperado',
      audience: 'Equipe',
      trigger: 'Recuperação de acesso pelo painel Kommite',
      email: accessRecoveryEmail({
        to: 'carla@example.com',
        name: 'Carla Souza',
        clinicName: contact.clinicName,
        link: 'https://app.luminix.beauty/login?acesso=link',
      }),
    },
    {
      key: 'client_welcome',
      label: 'Boas-vindas ao cliente',
      audience: 'Cliente',
      trigger: 'Cadastro no app do cliente',
      email: clientWelcomeEmail({ to: 'ana@example.com', clientName: 'Ana Paula', ...contact }),
    },
    {
      key: 'appointment_confirmed',
      label: 'Horário confirmado',
      audience: 'Cliente',
      trigger: 'Agendamento confirmado',
      email: appointmentConfirmedEmail(appointment),
    },
    {
      key: 'appointment_link',
      label: 'Link do agendamento',
      audience: 'Cliente',
      trigger: 'Espaço envia o link do horário',
      email: appointmentLinkEmail({ ...appointment, linkUrl: 'https://luminix.beauty/h/abc123' }),
    },
    {
      key: 'appointment_reminder',
      label: 'Lembrete do dia seguinte',
      audience: 'Cliente',
      trigger: 'Véspera do horário',
      email: appointmentReminderEmail(appointment),
    },
    {
      key: 'appointment_canceled',
      label: 'Horário cancelado pelo espaço',
      audience: 'Cliente',
      trigger: 'Espaço cancela',
      email: appointmentCanceledBySpaceEmail({
        ...appointment,
        reason: 'Imprevisto da profissional',
      }),
    },
    {
      key: 'appointment_no_show',
      label: 'Falta registrada',
      audience: 'Cliente',
      trigger: 'Cliente não compareceu',
      email: appointmentNoShowEmail({ ...appointment, money: null }),
    },
    {
      key: 'client_birthday',
      label: 'Aniversário',
      audience: 'Cliente',
      trigger: 'Dia do aniversário',
      email: clientBirthdayEmail({
        to: 'ana@example.com',
        clientName: 'Ana Paula',
        gift: null,
        voucher: { type: 'percent', value: 15, expiresOn: '2027-01-31' },
        ...contact,
      }),
    },
    {
      key: 'client_winback',
      label: 'Saudade',
      audience: 'Cliente',
      trigger: 'Cliente sumido há um tempo',
      email: clientWinbackEmail({
        to: 'ana@example.com',
        clientName: 'Ana Paula',
        voucher: { type: 'fixed', value: 2000, expiresOn: '2027-01-31' },
        ...contact,
      }),
    },
    {
      key: 'client_voucher',
      label: 'Voucher',
      audience: 'Cliente',
      trigger: 'Espaço dá um voucher',
      email: clientVoucherEmail({
        to: 'ana@example.com',
        clientName: 'Ana Paula',
        type: 'percent',
        value: 20,
        expiresOn: '2027-01-31',
        ...contact,
      }),
    },
    {
      key: 'platform_goal',
      label: 'Meta atingida',
      audience: 'Kommite',
      trigger: 'Uma meta do painel foi batida',
      email: platformAlertEmail({
        to: 'voce@kommite.com',
        kind: 'goal',
        title: 'Primeira meta: 50 usuários ativos (não isentos)',
        detail: 'Agora são 50 espaços ativos que não são isentos.',
      }),
    },
    {
      key: 'platform_alert',
      label: 'Alerta de saúde',
      audience: 'Kommite',
      trigger: 'Algo saiu do normal',
      email: platformAlertEmail({
        to: 'voce@kommite.com',
        kind: 'opened',
        title: 'Worker sem batida',
        detail: 'O worker não dá sinal há 7 minutos.',
      }),
    },
  ]
}

/** HTML with inline images turned into data URIs, ready for an iframe. */
export function previewHtml(email: OutgoingEmail) {
  let html = email.html
  for (const image of email.inline ?? [])
    html = html.replaceAll(`cid:${image.contentId}`, `data:image/png;base64,${image.base64}`)
  return html
}
