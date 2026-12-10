'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { expiresAt, levelNames } from '@luminix/contracts/anamnesis'
import { useState } from 'react'
import {
  ArrowLeftRight,
  ExternalLink,
  MapPin,
  Smartphone,
  Bell,
  ClipboardList,
  CreditCard,
  Gift,
  Globe,
  History,
  Info,
  KeyRound,
  LifeBuoy,
  LogOut,
  UserRound,
  UserX,
} from 'lucide-react'
import { signOut, useClient } from '../../../../lib/client-app/store'
import { AccountSheets, Row, type Panel } from '../../../../components/client-app/account-sheets'
import { SignInOptions } from '../../../../components/client-app/sign-in-options'
import { Avatar, Lines, SpaceLogo } from '../../../../components/client-app/ui'

export default function ProfilePage() {
  const router = useRouter()
  const { account, space, anamnesis } = useClient()
  const [panel, setPanel] = useState<Panel>(null)
  if (!account || !space || !anamnesis) return null

  const expiry = expiresAt(anamnesis, space.rules)
  const validity = expiry
    ? `vale até ${expiry.toLocaleDateString('pt-BR')}`
    : `respondida em ${new Date(anamnesis.answeredAt).toLocaleDateString('pt-BR')}`
  const spaceCount = Object.keys(account.spaces).length

  return (
    <div className="ca-page ca-profile">
      <header className="ca-profile-card">
        <Lines />
        <Avatar name={account.name} photo={anamnesis.photo} size={76} />
        <div>
          <h1>{account.name}</h1>
          <p>{account.email}</p>
          {account.phone && <p>{account.phone}</p>}
        </div>
      </header>

      <section className="ca-profile-space" aria-label="Seu espaço">
        <div className="ca-profile-space-head">
          <SpaceLogo space={space.summary} size={52} />
          <span className="ca-list-text">
            <small>
              {spaceCount === 1 ? 'Seu espaço' : `Espaço atual · ${spaceCount} vinculados`}
            </small>
            <strong>{space.summary.name}</strong>
            {space.summary.city ? <small>{space.summary.city}</small> : null}
          </span>
          <Link href="/cliente/espacos" className="ca-chip-button">
            <ArrowLeftRight size={15} aria-hidden /> Trocar
          </Link>
        </div>
        <div className="ca-profile-space-actions">
          <a href="/cliente/localizacao" target="_blank" rel="noopener noreferrer">
            <MapPin size={16} aria-hidden /> Ver localização
          </a>
          <a href={`/c/${space.summary.slug}`} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={16} aria-hidden /> Ver página
          </a>
        </div>
      </section>

      <section className="ca-app-banner" aria-label="Aplicativo do Luminix">
        <span className="ca-app-banner-icon" aria-hidden>
          <Smartphone size={26} />
        </span>
        <div className="ca-app-banner-text">
          <strong>Baixe o app do Luminix</strong>
          <small>Seus horários, lembretes e o espaço a um toque no celular.</small>
        </div>
        <div className="ca-app-banner-stores">
          <button type="button" className="ca-store" disabled>
            <Image src="/clinic/app-store.webp" alt="" width={24} height={24} unoptimized />
            <span>
              <small>Em breve na</small>
              <strong>App Store</strong>
            </span>
          </button>
          <button type="button" className="ca-store" disabled>
            <Image src="/clinic/google-play.webp" alt="" width={24} height={24} unoptimized />
            <span>
              <small>Em breve no</small>
              <strong>Google Play</strong>
            </span>
          </button>
        </div>
      </section>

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
            <Row
              icon={<ClipboardList size={18} />}
              label="Ficha de anamnese"
              hint={`${levelNames[anamnesis.level]}${space.shareAnamnesis ? '' : ' só deste espaço'} · ${validity}`}
              href="/cliente/perfil/ficha"
            />
            <Row
              icon={<CreditCard size={18} />}
              label="Pagamentos"
              hint="Cartões salvos"
              href="/cliente/perfil/pagamentos"
            />
            <Row
              icon={<Gift size={18} />}
              label="Presentes"
              hint="Dar um pacote de presente"
              href="/cliente/presentes"
            />
            <Row
              icon={<History size={18} />}
              label="Histórico"
              hint="Atendimentos e pagamentos"
              href="/cliente/historico"
            />
            <Row
              icon={<KeyRound size={18} />}
              label="Acesso e senha"
              hint="Senha de entrada"
              onClick={() => setPanel('password')}
            />
          </ul>
        </section>
        <section>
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
            <Row
              icon={<UserX size={18} />}
              label="Excluir conta"
              hint="Apagar sua conta e seus dados"
              href="/cliente/excluir-conta"
            />
          </ul>
        </section>
      </div>

      <SignInOptions />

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

      <AccountSheets
        panel={panel}
        onClose={() => setPanel(null)}
        account={account}
        spaceName={space.summary.name}
      />
    </div>
  )
}
