'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ArrowLeft, Bell, Globe, Info, KeyRound, LifeBuoy, LogOut, UserRound } from 'lucide-react'
import { signedInWithSocial, signOut, useClient } from '../../../lib/client-app/store'
import { AccountSheets, Row, type Panel } from '../../../components/client-app/account-sheets'
import { Splash } from '../../../components/client-app/shell'
import { Toaster } from '../../../components/client-app/toast'
import { Avatar, Lines } from '../../../components/client-app/ui'

/**
 * The person's own profile, reached from "Meus espaços": account and site only. What belongs to a
 * space (page, address, record, payments) stays in that space's profile.
 */
export default function AccountPage() {
  const router = useRouter()
  const { ready, account } = useClient()
  const [panel, setPanel] = useState<Panel>(null)
  useEffect(() => {
    if (ready && !account) router.replace('/cliente/entrar')
  }, [ready, account, router])
  if (!ready || !account) return <Splash />

  return (
    <div className="ca ca-flow" data-theme="luminix">
      <div className="ca-flow-card ca-profile">
        <header className="ca-flow-top">
          <button
            type="button"
            className="ca-icon-button"
            aria-label="Voltar"
            onClick={() => router.push('/cliente/espacos')}
          >
            <ArrowLeft size={18} aria-hidden />
          </button>
          <span className="ca-wordmark">Meu perfil</span>
        </header>

        <div className="ca-window">
          <div className="ca-profile-card">
            <Lines />
            <Avatar name={account.name} photo={account.anamnesis?.photo} size={76} />
            <div>
              <h1>{account.name}</h1>
              <p>{account.email}</p>
              {account.phone && <p>{account.phone}</p>}
            </div>
          </div>

          <div className="ca-profile-grid">
            <section>
              <h2>Conta</h2>
              <ul className="ca-list ca-menu">
                <Row
                  icon={<UserRound size={18} />}
                  label="Meus dados"
                  hint="Nome, celular e e-mail"
                  onClick={() => setPanel('data')}
                />
                {!signedInWithSocial() && (
                  <Row
                    icon={<KeyRound size={18} />}
                    label="Acesso e senha"
                    hint="Senha de entrada"
                    onClick={() => setPanel('password')}
                  />
                )}
              </ul>
              <h2>Preferências</h2>
              <ul className="ca-list ca-menu">
                <Row
                  icon={<Bell size={18} />}
                  label="Notificações"
                  hint={account.notify.reminders ? 'Lembretes ativos' : 'Lembretes desativados'}
                  onClick={() => setPanel('notify')}
                />
                <Row
                  icon={<Globe size={18} />}
                  label="Idioma"
                  hint="Português (Brasil)"
                  onClick={() => setPanel('language')}
                />
              </ul>
            </section>
            <section>
              <h2>Suporte</h2>
              <ul className="ca-list ca-menu">
                <Row
                  icon={<LifeBuoy size={18} />}
                  label="Ajuda"
                  hint="Perguntas frequentes"
                  onClick={() => setPanel('help')}
                />
                <Row
                  icon={<Info size={18} />}
                  label="Sobre o Luminix"
                  hint="Versão, termos e privacidade"
                  onClick={() => setPanel('about')}
                />
              </ul>
            </section>
          </div>

          <button
            type="button"
            className="ca-button ghost ca-signout"
            onClick={() => {
              signOut()
              router.replace('/cliente/entrar')
            }}
          >
            <LogOut size={18} aria-hidden /> Sair da conta
          </button>
          <button
            type="button"
            className="ca-delete-link"
            onClick={() => router.push('/cliente/excluir-conta')}
          >
            Excluir minha conta
          </button>
        </div>
      </div>
      <AccountSheets panel={panel} onClose={() => setPanel(null)} account={account} />
      <Toaster />
    </div>
  )
}
