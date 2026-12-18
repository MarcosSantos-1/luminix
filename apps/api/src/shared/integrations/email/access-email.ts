import { escapeHtml, firstName, renderEmail } from './layout.js'
import type { OutgoingEmail } from './mailer.js'

const roleNames: Record<string, string> = {
  manager: 'Gerente',
  team: 'Equipe',
  owner: 'Proprietária',
}

/** Staff invitation: the button signs in once and opens the first access (password, photo). */
export function staffInviteEmail(input: {
  to: string
  name: string
  clinicName: string
  role: string
  link: string
}): OutgoingEmail {
  const first = firstName(input.name)
  const clinic = escapeHtml(input.clinicName)
  const role = roleNames[input.role] ?? 'Equipe'
  return {
    to: input.to,
    tag: 'staff_invite',
    subject: `Seu acesso ao ${input.clinicName} no Luminix`,
    ...renderEmail({
      preheader: `Você recebeu acesso como ${role}. Entre com um clique.`,
      eyebrow: `Acesso · ${escapeHtml(role)}`,
      title: `${escapeHtml(first)}, seu acesso ao ${clinic} está pronto`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `O <strong>${clinic}</strong> liberou para você o painel do Luminix com o nível <strong>${escapeHtml(role)}</strong>.`,
            'Toque no botão abaixo para entrar. No primeiro acesso você cria a sua senha e coloca a sua foto; depois é só entrar com e-mail e senha.',
          ],
        },
      ],
      button: { label: 'Entrar no painel', href: input.link },
      linkFallback: true,
      footnote:
        'O link vale por pouco tempo e só funciona uma vez. Se expirar, peça um novo convite à responsável pelo espaço. Se você não esperava este convite, ignore este e-mail.',
    }),
    text: [
      `${first}, seu acesso ao ${input.clinicName} está pronto.`,
      '',
      `Você recebeu acesso ao painel do Luminix com o nível ${role}.`,
      'Entre pelo link abaixo e crie a sua senha no primeiro acesso:',
      input.link,
      '',
      'O link vale por pouco tempo e só funciona uma vez. Se você não esperava este convite, ignore este e-mail.',
    ].join('\n'),
  }
}

/**
 * Kommite support gave a lost access back: the e-mail and the password were reset. The button
 * signs in once (it confirms this address) and opens the first access to create a new password.
 */
export function accessRecoveryEmail(input: {
  to: string
  name: string
  clinicName: string
  link: string
}): OutgoingEmail {
  const first = firstName(input.name, '')
  const clinic = escapeHtml(input.clinicName)
  return {
    to: input.to,
    tag: 'access_recovery',
    subject: 'Seu acesso ao Luminix foi recuperado',
    ...renderEmail({
      preheader: 'Entre com um clique e crie a sua nova senha.',
      eyebrow: 'Segurança da conta',
      title: first ? `${escapeHtml(first)}, seu acesso está de volta` : 'Seu acesso está de volta',
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `A pedido seu, o suporte do Luminix colocou este e-mail como o seu acesso ao painel${clinic ? ` do <strong>${clinic}</strong>` : ''}. A senha antiga e os acessos pelo Google ou pela Apple foram desligados.`,
            'Toque no botão abaixo para entrar e criar a nova senha. Depois, em Minha conta, você pode vincular de novo o Google, a Apple ou outro e-mail.',
          ],
        },
      ],
      button: { label: 'Entrar e criar senha', href: input.link },
      linkFallback: true,
      footnote:
        'O link vale por pouco tempo e só funciona uma vez. Se expirar, fale com o suporte do Luminix pelo WhatsApp. Se você não pediu esta recuperação, avise o suporte agora.',
    }),
    text: [
      first ? `${first}, seu acesso está de volta.` : 'Seu acesso está de volta.',
      '',
      `A pedido seu, o suporte do Luminix colocou este e-mail como o seu acesso ao painel${input.clinicName ? ` do ${input.clinicName}` : ''}.`,
      'Entre pelo link abaixo e crie a nova senha:',
      input.link,
      '',
      'O link vale por pouco tempo e só funciona uma vez. Se você não pediu esta recuperação, avise o suporte agora.',
    ].join('\n'),
  }
}

/**
 * "Esqueci a senha": our own e-mail (logo, sender, wording) instead of Firebase's generic one.
 * The button opens Luminix's own page, which sets the new password with the one-time code.
 */
export function passwordResetEmail(input: {
  to: string
  name: string
  link: string
  area: 'gestao' | 'cliente'
}): OutgoingEmail {
  const first = firstName(input.name, '')
  const greeting = first ? `${escapeHtml(first)}, vamos` : 'Vamos'
  const where = input.area === 'gestao' ? 'o painel de gestão do Luminix' : 'a sua conta Luminix'
  return {
    to: input.to,
    tag: 'password_reset',
    subject: 'Crie uma nova senha no Luminix',
    ...renderEmail({
      preheader: 'Recebemos um pedido para trocar a sua senha. O link vale por 1 hora.',
      eyebrow: 'Segurança da conta',
      title: `${greeting} criar uma nova senha`,
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `Recebemos um pedido para trocar a senha de acesso a ${where} com este e-mail.`,
            'Toque no botão abaixo e escolha a nova senha. Depois é só entrar normalmente.',
          ],
        },
      ],
      button: { label: 'Criar nova senha', href: input.link },
      linkFallback: true,
      footnote:
        'O link vale por 1 hora e só funciona uma vez. Se não foi você que pediu, ignore este e-mail: a sua senha atual continua valendo e ninguém entra na sua conta sem ela.',
    }),
    text: [
      first ? `${first}, vamos criar uma nova senha.` : 'Vamos criar uma nova senha.',
      '',
      `Recebemos um pedido para trocar a senha de acesso a ${where} com este e-mail.`,
      'Crie a nova senha pelo link abaixo:',
      input.link,
      '',
      'O link vale por 1 hora e só funciona uma vez. Se não foi você que pediu, ignore este e-mail.',
    ].join('\n'),
  }
}

/**
 * Kommite support created and set up a space for someone. The button signs in once and opens the
 * first access (create the password); nothing here talks about a lost password.
 */
export function spaceCreatedEmail(input: {
  to: string
  name: string
  clinicName: string
  link: string
}): OutgoingEmail {
  const first = firstName(input.name, '')
  const clinic = escapeHtml(input.clinicName)
  return {
    to: input.to,
    tag: 'space_created',
    subject: 'Seu espaço no Luminix está pronto',
    ...renderEmail({
      preheader: 'Entre com um clique e crie a sua senha.',
      eyebrow: 'Boas-vindas',
      title: first ? `${escapeHtml(first)}, seu espaço está pronto` : 'Seu espaço está pronto',
      blocks: [
        {
          kind: 'paragraphs',
          html: [
            `O suporte do Luminix criou o espaço <strong>${clinic}</strong> para você.`,
            'Toque no botão abaixo para entrar. No primeiro acesso você cria a sua senha; depois é só entrar com e-mail e senha.',
          ],
        },
      ],
      button: { label: 'Entrar e criar senha', href: input.link },
      linkFallback: true,
      footnote:
        'O link vale por pouco tempo e só funciona uma vez. Se expirar, fale com o suporte do Luminix pelo WhatsApp. Se você não esperava este e-mail, ignore-o.',
    }),
    text: [
      `${first ? `${first}, seu` : 'Seu'} espaço ${input.clinicName} no Luminix está pronto.`,
      '',
      'Entre pelo link abaixo e crie a sua senha no primeiro acesso:',
      input.link,
      '',
      'O link vale por pouco tempo e só funciona uma vez. Se você não esperava este e-mail, ignore-o.',
    ].join('\n'),
  }
}
