import { Button, Drawer, useOverlayState } from '@heroui/react'
import Image from 'next/image'
import { ArrowLeft, BadgeCheck, Check, Headphones } from 'lucide-react'
import type { ReactNode } from 'react'
import { supportWhatsAppUrl } from '@/components/manager/support'
import { stepInfo } from './model'
import { OnboardingLook, OnboardingStyleButton, OnboardingStylePanel } from './style-panel'

export function OnboardingShell({
  step,
  availableThrough,
  busy,
  preview = false,
  banner,
  onBack,
  onSelectStep,
  children,
}: {
  step: number
  availableThrough: number
  busy: boolean
  preview?: boolean
  banner?: ReactNode
  onBack: () => void
  onSelectStep: (index: number) => void
  children: ReactNode
}) {
  const current = stepInfo[step]
  const progress = Math.round(((availableThrough + 1) / stepInfo.length) * 100)
  const minimumStep = 0
  const lastAvailable = preview ? stepInfo.length - 1 : availableThrough
  const stepsMenu = useOverlayState()
  return (
    <main className="ob2" data-surface="glass">
      <div className="ob2-top">
        <div className="ob2-brand-row">
          <a
            href="https://luminix.beauty"
            target="_blank"
            rel="noopener"
            aria-label="Site do Luminix"
          >
            <Image
              className="ob2-logo"
              src="/brand/logo-letter-white.webp"
              alt="Luminix"
              width={190}
              height={34}
            />
          </a>
          <div className="ob2-brand-actions">
            <Button
              className="ob2-icon ob2-back-desktop"
              isIconOnly
              variant="ghost"
              aria-label="Voltar"
              isDisabled={step <= minimumStep || busy}
              onPress={onBack}
            >
              <ArrowLeft />
            </Button>
            <Button className="ob2-exit" variant="ghost" isDisabled>
              Pular
            </Button>
          </div>
        </div>
        {banner}
        <header className="ob2-bar">
          <Button
            className="ob2-icon ob2-back-mobile"
            isIconOnly
            variant="ghost"
            aria-label="Voltar"
            isDisabled={step <= minimumStep || busy}
            onPress={onBack}
          >
            <ArrowLeft />
          </Button>
          <Drawer state={stepsMenu}>
            <Drawer.Trigger className="ob2-steps-trigger" aria-label="Ver etapas">
              <span className="ob2-steps" aria-hidden>
                {stepInfo.map((item, index) => (
                  <i key={item.key} className={index <= step ? 'on' : ''} />
                ))}
              </span>
            </Drawer.Trigger>
            <Drawer.Backdrop variant="blur" className="ob2-drawer">
              <Drawer.Content placement="right">
                <Drawer.Dialog className="ob2-drawer-dialog">
                  <Drawer.Header>
                    <Drawer.Heading>Etapas do cadastro</Drawer.Heading>
                    <Drawer.CloseTrigger />
                  </Drawer.Header>
                  <Drawer.Body className="ob2-form ob2-step-sheet">
                    <p className="ob2-step-lead">
                      Etapa {step + 1} de {stepInfo.length}.{' '}
                      {preview
                        ? 'Escolha qualquer etapa para experimentar.'
                        : 'O que você já preencheu fica salvo para retomar depois.'}
                    </p>
                    <ol className="ob2-step-list ob2-step-menu">
                      {stepInfo.map((item, index) => (
                        <li
                          key={item.key}
                          className={
                            index === step ? 'current' : index <= availableThrough ? 'done' : ''
                          }
                        >
                          <Button
                            className="ob2-drawer-step"
                            variant="ghost"
                            isDisabled={busy || index < minimumStep || index > lastAvailable}
                            onPress={() => {
                              onSelectStep(index)
                              stepsMenu.close()
                            }}
                          >
                            <span className="ob2-step-num">{index + 1}</span>
                            <div className="ob2-step-copy">
                              <strong>
                                {item.label}
                                {index !== step && index <= availableThrough ? (
                                  <BadgeCheck className="ob2-step-verified" size={16} aria-hidden />
                                ) : null}
                              </strong>
                              <small>{item.title}</small>
                            </div>
                          </Button>
                        </li>
                      ))}
                    </ol>
                    <a
                      className="ob2-support-link"
                      href={supportWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Headphones size={16} aria-hidden /> Falar com o suporte
                    </a>
                  </Drawer.Body>
                </Drawer.Dialog>
              </Drawer.Content>
            </Drawer.Backdrop>
          </Drawer>
          <OnboardingStyleButton className="ob2-style-trigger" />
          <a
            className="button button--ghost button--icon-only ob2-icon ob2-support-phone"
            href={supportWhatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Suporte pelo WhatsApp"
          >
            <Headphones />
          </a>
        </header>
        <div className="ob2-heading">
          <h1 id="onboarding-title" tabIndex={-1}>
            {current.title}
          </h1>
          {current.text ? <p>{current.text}</p> : null}
        </div>
      </div>
      <div className="ob2-board">
        <aside className="ob2-rail">
          <div className="ob2-rail-meter">
            <span>Progresso</span>
            <strong>{progress}%</strong>
          </div>
          <i className="ob2-rail-track" aria-hidden>
            <span style={{ width: `${progress}%` }} />
          </i>
          <ol>
            {stepInfo.map((item, index) => (
              <li key={item.key}>
                <Button
                  className={
                    index === step
                      ? 'ob2-rail-item is-current'
                      : index <= availableThrough
                        ? 'ob2-rail-item is-done'
                        : 'ob2-rail-item'
                  }
                  variant="ghost"
                  isDisabled={busy || index < minimumStep || index > lastAvailable}
                  onPress={() => onSelectStep(index)}
                >
                  <span>
                    {index !== step && index <= availableThrough ? <Check size={15} /> : index + 1}
                  </span>
                  {item.label}
                </Button>
              </li>
            ))}
          </ol>
          <a
            className="ob2-support-link"
            href={supportWhatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Headphones size={16} aria-hidden /> Falar com o suporte
          </a>
        </aside>
        <div className="ob2-column">{children}</div>
      </div>
      <OnboardingStyleButton className="ob2-style-trigger is-floating" />
      <OnboardingStylePanel />
      <OnboardingLook />
    </main>
  )
}
