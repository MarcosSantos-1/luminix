'use client'

import { Button } from '@heroui/react'
import { ArrowRight, BellRing, Gift, ListChecks, Smartphone, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { pushState, type PushState } from '@/lib/web-push'
import { remainingPlanDays } from '@/lib/plan-days'
import type { PlanAccess } from './manager-plan'
import { QuickModal } from './quick-modal'
import type { ClinicApi } from './settings/clinic-api'
import { PushSettings } from './workspace/push-settings'
import './tour-finish.css'

const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' })

/**
 * End of the tour: welcome, the 12 free days, a strong ask for notifications (every time it
 * shows, until they are on) and where the next steps live.
 */
export function TourFinishModal({
  isOpen,
  firstName,
  trialEndsAt,
  access,
  api,
  onInstall,
  onClose,
}: {
  isOpen: boolean
  firstName: string
  trialEndsAt?: string | null
  access?: PlanAccess | null
  api?: ClinicApi
  onInstall: () => void
  onClose: () => void
}) {
  const [push, setPush] = useState<PushState | 'loading'>('loading')
  const [now] = useState(() => Date.now())
  useEffect(() => {
    if (!isOpen) return
    void pushState()
      .then(setPush)
      .catch(() => setPush('unsupported'))
  }, [isOpen])

  const paying = access?.state === 'active'
  const end = Date.parse(access?.trialEndsAt ?? trialEndsAt ?? '')
  const left = Number.isFinite(end) ? remainingPlanDays(end, now) : 12
  const until = Number.isFinite(end) ? dayMonth.format(end) : null

  return (
    <QuickModal
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      title={`Boas-vindas ao Luminix, ${firstName}!`}
      subtitle="Você já conhece o painel. Agora é deixar a agenda encher."
      badge={
        <>
          <Sparkles size={13} aria-hidden /> Tudo pronto
        </>
      }
      footer={
        <Button onPress={onClose}>
          Começar a usar <ArrowRight size={16} aria-hidden />
        </Button>
      }
    >
      <div className="tf">
        {paying ? null : (
          <section className="tf-trial" aria-labelledby="tf-trial-title">
            <Gift size={22} aria-hidden />
            <div>
              <h3 id="tf-trial-title">
                {left > 0 ? `Seus 12 dias grátis já começaram` : 'Seu período grátis terminou'}
              </h3>
              <p>
                {left > 0
                  ? `Sem cartão e sem compromisso. ${left === 1 ? 'Falta 1 dia' : `Faltam ${left} dias`}${until ? `, até ${until}` : ''}. Use tudo à vontade.`
                  : 'Assine em Meu plano para continuar recebendo agendamentos.'}
              </p>
            </div>
          </section>
        )}

        <section className="tf-push" aria-labelledby="tf-push-title" data-state={push}>
          <BellRing size={22} aria-hidden />
          <div>
            <h3 id="tf-push-title">
              {push === 'on' ? 'Avisos ligados' : 'Ative os avisos de agendamento'}
            </h3>
            <p>
              {push === 'on'
                ? 'Você fica sabendo na hora de cada agendamento, cancelamento e confirmação.'
                : 'É assim que você fica sabendo na hora quando uma cliente agenda pelo site, cancela ou confirma presença, mesmo com o Luminix fechado.'}
            </p>
            {push === 'unsupported' ? (
              <div className="tf-inline">
                <p>
                  Neste navegador os avisos só chegam com o Luminix na tela inicial (no iPhone, pelo
                  Safari).
                </p>
                <Button size="sm" variant="secondary" onPress={onInstall}>
                  <Smartphone size={15} aria-hidden /> Ver como colocar
                </Button>
              </div>
            ) : push === 'denied' ? (
              <div className="tf-inline">
                <p>
                  Este navegador está bloqueando os avisos. Para liberar: toque no cadeado (ou nos
                  ajustes) ao lado do endereço → Notificações → Permitir. Depois recarregue a página
                  e ative em Configurações → Personalização.
                </p>
              </div>
            ) : push === 'on' || push === 'loading' ? null : api ? (
              <PushSettings api={api} className="tf-push-card" />
            ) : (
              <p className="tf-demo">No painel do seu espaço, aqui aparece o botão Ativar.</p>
            )}
          </div>
        </section>

        <section className="tf-next" aria-labelledby="tf-next-title">
          <ListChecks size={22} aria-hidden />
          <div>
            <h3 id="tf-next-title">Seus próximos passos ficam no Início</h3>
            <p>
              A lista de primeiros passos se marca sozinha: serviços, horários, site, link para as
              clientes, primeiro agendamento. Para rever o tour, use o botão no fim da lista.
            </p>
          </div>
        </section>
      </div>
    </QuickModal>
  )
}
