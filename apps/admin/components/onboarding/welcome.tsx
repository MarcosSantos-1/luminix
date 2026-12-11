'use client'

import { Button } from '@heroui/react'
import Image from 'next/image'
import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { signOut } from 'firebase/auth'
import { OnboardingLook, OnboardingStyleButton, OnboardingStylePanel } from './style-panel'
import { SupportBubble, SupportRow } from './support'
import { getFirebaseAuth } from '@/lib/firebase'

const preview = [
  {
    title: 'Seu negócio',
    text: 'Nome, logo e endereço.',
    icon: '/brand/onboarding/studio-1.webp',
  },
  {
    title: 'Serviços e equipe',
    text: 'Preços e quem atende.',
    icon: '/brand/onboarding/team2.webp',
  },
  {
    title: 'Sua agenda',
    text: 'Horários e regras.',
    icon: '/brand/onboarding/calendar-3.webp',
  },
] as const

export function WelcomeStep({
  busy,
  onStart,
  preview: isPreview = false,
  banner,
}: {
  busy: boolean
  onStart: () => void
  preview?: boolean
  banner?: ReactNode
}) {
  const router = useRouter()
  const [leaving, setLeaving] = useState(false)
  const [leaveError, setLeaveError] = useState('')

  async function leave() {
    setLeaving(true)
    setLeaveError('')
    try {
      await signOut(getFirebaseAuth())
      router.replace('/login')
    } catch {
      setLeaveError('Não foi possível sair. Tente novamente.')
      setLeaving(false)
    }
  }

  return (
    <main className="ob2 ob2-is-welcome" data-surface="glass">
      <div className="ob2-welcome-frame">
        <header className="ob2-welcome-head">
          <Image
            className="ob2-logo"
            src="/brand/logo-letter-white.webp"
            alt="Luminix"
            width={190}
            height={34}
            priority
          />
          <OnboardingStyleButton className="ob2-style-trigger is-phone" />
          {!isPreview && (
            <Button
              className="ob2-exit"
              variant="ghost"
              isDisabled={busy || leaving}
              onPress={() => void leave()}
            >
              {leaving ? 'Saindo…' : 'Sair'}
            </Button>
          )}
        </header>
        {banner}
        <section className="ob2-welcome-card">
          <div className="ob2-welcome-body">
            <div className="ob2-welcome-copy">
              <h1>Vamos preparar seu espaço?</h1>
              <p className="ob2-welcome-lead">Em poucos passos sua agenda fica pronta.</p>
              <ol className="ob2-welcome-steps">
                {preview.map((item) => (
                  <li key={item.title}>
                    <Image
                      className="ob2-welcome-step-icon"
                      src={item.icon}
                      alt=""
                      width={1254}
                      height={1254}
                    />
                    <div>
                      <strong>{item.title}</strong>
                      <small>{item.text}</small>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="ob2-welcome-pace">
                {isPreview ? (
                  'Passe pelas etapas e experimente os ajustes do cadastro.'
                ) : (
                  <>
                    <strong>Faça no seu ritmo.</strong> O progresso fica salvo.
                  </>
                )}
              </p>
              {leaveError ? (
                <p className="ob2-welcome-error" role="alert">
                  {leaveError}
                </p>
              ) : null}
              <div className="ob2-welcome-actions">
                <Button
                  className="ob2-cta"
                  fullWidth
                  isDisabled={busy || leaving}
                  onPress={onStart}
                >
                  {busy ? 'Salvando…' : 'Começar configuração'}
                </Button>
              </div>
            </div>
            <figure className="ob2-welcome-figure">
              <Image
                className="ob2-welcome-art"
                src="/brand/onboarding/ministudio-illustration.webp"
                alt="Ilustração de um miniestúdio de atendimento, com maca, espelho e plantas."
                width={1312}
                height={1199}
                priority
              />
            </figure>
          </div>
        </section>
        <SupportRow className="is-phone-only" />
      </div>
      <SupportBubble />
      <OnboardingStylePanel />
      <OnboardingLook />
    </main>
  )
}
