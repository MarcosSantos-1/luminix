'use client'

import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { changePassword, updateAccount } from '../../lib/client-app/store'
import type { Account } from '../../lib/client-app/types'
import { ContactFields, readContact } from './contact-fields'
import { SignInOptions } from './sign-in-options'
import { toast } from './toast'
import { Sheet } from './ui'

export type Panel = 'data' | 'notify' | 'language' | 'password' | 'help' | 'about' | null

const languages = [
  { value: 'pt-BR', label: 'Português (Brasil)', ready: true },
  { value: 'en', label: 'English', ready: false },
  { value: 'es', label: 'Español', ready: false },
] as const

const faq = [
  [
    'Como marco um horário?',
    'Toque no botão + da barra inferior, escolha o serviço, o dia e o horário. Alguns serviços são confirmados na hora; outros, pelo espaço.',
  ],
  [
    'Posso remarcar ou cancelar?',
    'Sim. Abra a Agenda, toque no horário e escolha Remarcar ou Cancelar. As regras de prazo são definidas por cada espaço.',
  ],
  [
    'Frequento mais de um espaço. Preciso de outra conta?',
    'Não. A mesma conta Luminix serve para todos. Use Trocar de espaço para alternar; ficha e histórico são separados.',
  ],
  [
    'Quem vê meus dados?',
    'Os espaços que você adiciona recebem nome, celular e e-mail. A ficha de saúde, só o que você informar a cada um.',
  ],
] as const

export function Row({
  icon,
  label,
  hint,
  onClick,
  href,
}: {
  icon: ReactNode
  label: string
  hint?: string
  onClick?: () => void
  href?: string
}) {
  const content = (
    <>
      <span className="ca-list-icon">{icon}</span>
      <span className="ca-list-text">
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <ChevronRight size={17} aria-hidden />
    </>
  )
  return (
    <li>
      {href ? (
        <Link href={href}>{content}</Link>
      ) : (
        <button type="button" onClick={onClick}>
          {content}
        </button>
      )}
    </li>
  )
}

/** The account panels, shared by the space profile and the person's own profile. */
export function AccountSheets({
  panel,
  onClose,
  account,
  spaceName,
}: {
  panel: Panel
  onClose: () => void
  account: Account
  spaceName?: string
}) {
  const [message, setMessage] = useState('')
  const close = () => {
    setMessage('')
    onClose()
  }

  async function saveData(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const contact = readContact(event.currentTarget)
    if (contact.name.length < 2) return setMessage('Informe seu nome.')
    const failure = await updateAccount(contact)
    if (failure) return setMessage(failure)
    close()
    toast.success('Dados salvos')
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const problem = await changePassword(String(data.get('current')), String(data.get('next')))
    if (problem) return setMessage(problem)
    form.reset()
    close()
    toast.success('Senha alterada')
  }

  return (
    <>
      {panel === 'data' && (
        <Sheet title="Meus dados" onClose={close}>
          <form className="ca-form" onSubmit={saveData}>
            <ContactFields name={account.name} phone={account.phone} email={account.email} />
            <p className="ca-error" role="alert">
              {message}
            </p>
            <button className="ca-button" type="submit">
              Salvar
            </button>
          </form>
          <SignInOptions />
        </Sheet>
      )}

      {panel === 'password' && (
        <Sheet title="Acesso e senha" onClose={close}>
          <form className="ca-form" onSubmit={savePassword}>
            <label>
              Senha atual
              <input name="current" type="password" autoComplete="current-password" required />
            </label>
            <label>
              Nova senha
              <input
                name="next"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
              <small>Pelo menos 8 caracteres.</small>
            </label>
            <p className="ca-error" role="alert">
              {message}
            </p>
            <button className="ca-button" type="submit">
              Alterar senha
            </button>
          </form>
        </Sheet>
      )}

      {panel === 'notify' && (
        <Sheet title="Notificações" onClose={close}>
          {(
            [
              ['reminders', 'Lembretes de horário', 'Confirmações, remarcações e avisos do dia.'],
              ['promotions', 'Promoções do espaço', 'Condições especiais e novidades.'],
            ] as const
          ).map(([key, label, hint]) => (
            <label key={key} className="ca-toggle">
              <span>
                <strong>{label}</strong>
                <small>{hint}</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={account.notify[key]}
                onChange={(event) =>
                  updateAccount({ notify: { ...account.notify, [key]: event.target.checked } })
                }
              />
            </label>
          ))}
          <p className="ca-note">
            Por enquanto os avisos aparecem dentro da área do cliente. Push e WhatsApp chegam com o
            aplicativo.
          </p>
        </Sheet>
      )}

      {panel === 'language' && (
        <Sheet title="Idioma" onClose={close}>
          <fieldset className="ca-options">
            <legend>Idioma da área do cliente</legend>
            {languages.map(({ value, label, ready }) => (
              <label key={value} data-disabled={!ready || undefined}>
                <input
                  type="radio"
                  name="language"
                  checked={account.language === value}
                  disabled={!ready}
                  onChange={() => updateAccount({ language: value })}
                />
                {label}
                {!ready && <small>Em breve</small>}
              </label>
            ))}
          </fieldset>
        </Sheet>
      )}

      {panel === 'help' && (
        <Sheet title="Ajuda" onClose={close}>
          <div className="ca-faq">
            {faq.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
          <p className="ca-note">
            Dúvidas sobre um atendimento, valores ou prazos: fale direto com{' '}
            {spaceName ?? 'o espaço'}.
          </p>
        </Sheet>
      )}

      {panel === 'about' && (
        <Sheet title="Sobre o Luminix" onClose={close}>
          <div className="ca-detail">
            <p>
              O Luminix conecta você aos espaços de beleza e bem-estar que frequenta: horários,
              histórico e avisos em uma conta só.
            </p>
            <dl>
              <div>
                <dt>Versão</dt>
                <dd>0.2</dd>
              </div>
              <div>
                <dt>Conta criada em</dt>
                <dd>{new Date(account.createdAt).toLocaleDateString('pt-BR')}</dd>
              </div>
            </dl>
          </div>
          <a className="ca-link" href="/termos" target="_blank" rel="noopener noreferrer">
            Termos de uso
          </a>
          <a className="ca-link" href="/privacidade" target="_blank" rel="noopener noreferrer">
            Política de privacidade
          </a>
        </Sheet>
      )}
    </>
  )
}
