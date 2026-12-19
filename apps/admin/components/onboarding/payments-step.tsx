'use client'

import { CancelRuleLines } from '@/components/manager/settings/cancel-rules'
import { ConnectPanel, type ConnectPhase } from '@/components/payments/connect-panel'
import { Button, Card, toast } from '@heroui/react'
import { ArrowLeft, ArrowRight, Banknote, Check, CreditCard, Minus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DepositAmounts, DepositSettings, PixFields } from './deposit-settings'
import type { Payload } from './model'
import { SinalRules } from './rules-review'
import { ChoiceCard, GlassSelect, StepEnd, type FieldErrors } from './ui'

const parts = [
  { id: 'where', title: 'Onde receber' },
  { id: 'account', title: 'Sua conta' },
  { id: 'packages', title: 'Pacotes' },
  { id: 'deposit', title: 'Sinal' },
  { id: 'absence', title: 'Faltas e devoluções' },
] as const

/** Public Stripe Brazil prices (stripe.com/br/pricing), checked on 2026-12-09. */
export const stripeFees = {
  card: '3,99% + R$ 0,39',
  pix: '1,19%',
  cardDays: '30 dias',
  pixDays: '2 dias úteis',
}

function Points({ good, bad }: { good: ReactNode[]; bad: ReactNode[] }) {
  return (
    <ul className="ob2-pay-points">
      {good.map((item, index) => (
        <li key={`good-${index}`} className="is-good">
          <Check size={15} aria-hidden /> <span>{item}</span>
        </li>
      ))}
      {bad.map((item, index) => (
        <li key={`bad-${index}`} className="is-bad">
          <Minus size={15} aria-hidden /> <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="ob2-panel">
      <Card.Content className="ob2-form">
        <h3 className="ob2-pay-title">{title}</h3>
        {children}
      </Card.Content>
    </Card>
  )
}

// A stable value: a fresh {} on each render would look like a new problem every time.
const noErrors: FieldErrors = {}

/** "Pagamentos" in small steps, one decision at a time. */
export function PaymentsStep({
  clinicId,
  payload,
  setPayload,
  error,
  fieldErrors = noErrors,
  footer,
  onReadyChange,
  onSettledChange,
  preview = false,
  editing = false,
  afterDeposit,
}: {
  clinicId: string
  payload: Payload
  setPayload: (value: Payload) => void
  error: string
  fieldErrors?: FieldErrors
  onReadyChange: (ready: boolean) => void
  onSettledChange: (settled: boolean) => void
  preview?: boolean
  /** After the onboarding (Financeiro): every part open, saving from any of them. */
  editing?: boolean
  footer: ReactNode
  /** Shown at the end of "Sinal". */
  afterDeposit?: ReactNode
}) {
  const [phase, setPhase] = useState<ConnectPhase>('loading')
  const [part, setPart] = useState(0)
  const [reached, setReached] = useState(editing ? parts.length - 1 : 0)
  const preferences = payload.preferences
  const inApp = preferences.acceptInApp
  const depositOn = (preferences.depositScope ?? 'none') !== 'none'
  const current = parts[part]!.id

  // A problem found by "Continuar" opens the sub-step that holds the field.
  const [seenErrors, setSeenErrors] = useState(fieldErrors)
  if (seenErrors !== fieldErrors) {
    setSeenErrors(fieldErrors)
    const target =
      fieldErrors.depositPercent || fieldErrors.depositServices || (fieldErrors.pix && depositOn)
        ? 3
        : fieldErrors.pix || fieldErrors.payments
          ? 1
          : null
    if (target !== null) setPart(target)
  }

  function go(next: number) {
    setPart(next)
    setReached((value) => Math.max(value, next))
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const selectOutside = () => {
    onReadyChange(false)
    if (inApp && !editing) toast.info('Recebimento fora do app: você pode continuar sem a Stripe.')
    setPayload({
      ...payload,
      preferences: { ...preferences, acceptInApp: false, packagePaymentMode: 'clinic_only' },
    })
  }
  const selectInApp = () => {
    if (inApp) return
    setPhase('loading')
    setPayload({ ...payload, preferences: { ...preferences, acceptInApp: true } })
  }

  return (
    <div className="ob2-stack">
      <nav className="ob2-pay-steps" aria-label="Etapas de pagamento">
        {parts.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className={index === part ? 'is-current' : index <= reached ? 'is-done' : ''}
            aria-current={index === part ? 'step' : undefined}
            disabled={index > reached}
            onClick={() => go(index)}
          >
            <b>{index + 1}</b>
            <span>{item.title}</span>
          </button>
        ))}
      </nav>

      {current === 'where' ? (
        <>
          <div className="ob2-grid ob2-grid-payments" data-field="payments">
            <ChoiceCard
              className="ob2-pay-choice"
              title="Receber fora do app"
              detail="No espaço, por Pix, maquininha ou link seu"
              icon={<CreditCard size={22} />}
              selected={!inApp}
              selection="single"
              onPress={selectOutside}
            />
            <ChoiceCard
              className="ob2-pay-choice"
              title="Pagamentos no app"
              detail="A cliente paga pelo app, via Stripe"
              icon={<Banknote size={22} />}
              selected={inApp}
              selection="single"
              onPress={selectInApp}
            />
          </div>
          <p className="ob2-pay-warning" role="note">
            <strong>Pagamento pelo app não cai na hora.</strong> Cartão chega na sua conta em cerca
            de {stripeFees.cardDays}; Pix, em até {stripeFees.pixDays}. O primeiro repasse da Stripe
            pode levar de 7 a 14 dias.
          </p>
          <div className="ob2-pay-compare">
            <Block title="Fora do app">
              <Points
                good={[
                  'O dinheiro vai direto para você, na hora.',
                  'Sem taxa do Luminix ou da Stripe e sem cadastro.',
                ]}
                bad={[
                  'Você cobra: na clínica ou com um link de pagamento seu.',
                  'Sinal só pela sua chave Pix, conferido por você no extrato do banco.',
                  'Devolução de sinal é você quem faz.',
                ]}
              />
            </Block>
            <Block title="Pelo app">
              <Points
                good={[
                  'Pagamento confirmado sozinho, sem conferir extrato.',
                  'Estorno automático pela sua regra.',
                  'Mais cômodo para a cliente e processado com a segurança da Stripe.',
                ]}
                bad={[
                  `Taxa da Stripe: ${stripeFees.card} no cartão e ${stripeFees.pix} no Pix.`,
                  'A taxa não volta quando há estorno.',
                  'Não cai na hora e exige cadastro aprovado na Stripe.',
                ]}
              />
            </Block>
          </div>
        </>
      ) : null}

      {current === 'account' && !inApp ? (
        <Block title="Sua chave Pix">
          <p className="ob2-copy">
            A cliente paga direto para ela. Quando ela avisar que pagou, o Luminix te chama: você
            confere no extrato e confirma no painel ou respondendo no WhatsApp.
          </p>
          <PixFields payload={payload} setPayload={setPayload} fieldErrors={fieldErrors} />
          <p className="ob2-copy">
            Não achou o Pix? Toque em “Não localizei”: o horário continua reservado e você confirma
            quando ele aparecer. A chave só é obrigatória se você cobrar sinal.
          </p>
        </Block>
      ) : null}

      {inApp ? (
        // Kept mounted: it reports whether Stripe released the account while she keeps going.
        <div className="ob2-stack" hidden={current !== 'account'}>
          <Block title="Cadastro na Stripe">
            <p className="ob2-copy">
              A Stripe é quem recebe da cliente e deposita na sua conta; o Luminix não guarda o
              dinheiro. Informe os dados do negócio, um documento e a conta bancária. Depois,{' '}
              <strong>espere a confirmação da Stripe</strong>: ela pode pedir algo a mais.
            </p>
          </Block>
          {preview ? (
            <p className="ob2-copy">A conexão com a Stripe fica disponível no cadastro real.</p>
          ) : (
            <ConnectPanel
              key={clinicId}
              manage={editing}
              onReadyChange={onReadyChange}
              onSettledChange={onSettledChange}
              onPhaseChange={setPhase}
              onChooseOutside={selectOutside}
            />
          )}
          {phase === 'blocked' && !editing ? (
            // ADR-056: Stripe never holds the setup back.
            <p className="ob2-copy" role="note">
              Pode continuar o cadastro. Até a Stripe receber seus dados, o espaço funciona
              normalmente e as clientes pagam no espaço; o sinal só é cobrado se você informar uma
              chave Pix em Recebimentos. Depois, ligue o pagamento pelo app em Financeiro →
              Recebimentos. Se preferir,{' '}
              <Button className="ob2-quiet" variant="ghost" onPress={selectOutside}>
                receber fora do app
              </Button>
            </p>
          ) : phase === 'blocked' ? (
            <p className="ob2-copy">
              Enquanto a Stripe não receber seus dados, as clientes pagam no espaço. Se preferir,{' '}
              <Button className="ob2-quiet" variant="ghost" onPress={selectOutside}>
                receber fora do app
              </Button>
            </p>
          ) : null}
        </div>
      ) : null}

      {current === 'packages' ? (
        <Block title="Como os pacotes serão pagos?">
          <p className="ob2-copy">
            Pacote é a compra de várias sessões. <strong>No app não existe parcelamento</strong>: a
            cliente paga à vista, no Pix (taxa de {stripeFees.pix}) ou no crédito ({stripeFees.card}
            ). Quem quer parcelar paga na clínica, na sua maquininha ou link.
          </p>
          <p className="ob2-copy">
            Nos dois casos ela pode deixar o horário reservado para pagar na clínica ou, com
            pagamentos no app, já deixar pago.
          </p>
          <GlassSelect
            label="Onde a cliente paga o pacote?"
            value={preferences.packagePaymentMode}
            options={
              inApp
                ? [
                    { id: 'clinic_only', label: 'Na clínica (dá para parcelar)' },
                    { id: 'in_app', label: 'Pelo app, à vista' },
                    { id: 'both', label: 'A cliente escolhe (recomendado)' },
                  ]
                : [{ id: 'clinic_only', label: 'Na clínica' }]
            }
            onChange={(value) =>
              setPayload({
                ...payload,
                preferences: {
                  ...preferences,
                  packagePaymentMode: value as Payload['preferences']['packagePaymentMode'],
                },
              })
            }
          />
          {!inApp ? (
            <p className="ob2-copy">Para vender pacote pelo app, escolha pagamentos no app.</p>
          ) : null}
        </Block>
      ) : null}

      {current === 'deposit' ? (
        <>
          <DepositSettings payload={payload} setPayload={setPayload} fieldErrors={fieldErrors} />
          <DepositAmounts payload={payload} setPayload={setPayload} />
          {depositOn && !inApp ? (
            <Block title="Pix que recebe o sinal">
              <PixFields payload={payload} setPayload={setPayload} fieldErrors={fieldErrors} />
            </Block>
          ) : null}
          {afterDeposit}
        </>
      ) : null}

      {current === 'absence' ? (
        <>
          {editing ? (
            <Block title="Cancelar e remarcar">
              <p className="ob2-copy">
                Até quando a cliente muda o horário pelo app. Depois desse prazo, vale a regra do
                sinal logo abaixo. É o mesmo ajuste de Configurações → Regras e combinados: mudou
                aqui, muda lá.
              </p>
              <CancelRuleLines payload={payload} setPayload={setPayload} />
            </Block>
          ) : null}
          <SinalRules payload={payload} setPayload={setPayload} />
          {depositOn ? (
            <Block title="O que acontece com o dinheiro">
              {inApp ? (
                <p className="ob2-copy">
                  O Luminix estorna sozinho o que a regra manda devolver, no sinal ou no atendimento
                  pago inteiro. O que fica com você nunca passa do valor do sinal, e a cliente vê
                  isso antes de cancelar.
                </p>
              ) : (
                <p className="ob2-copy">
                  No Pix o dinheiro está com você. Quando a regra manda devolver (inclusive numa
                  falta), o painel mostra <strong>“Sinais para devolver”</strong> com o valor: você
                  faz o Pix e marca como devolvido. Quando a regra deixa com você, não aparece nada
                  para devolver, e a cliente é avisada ao cancelar.
                </p>
              )}
              <p className="ob2-copy">Nos pacotes, a sessão volta para o saldo da cliente.</p>
            </Block>
          ) : null}
        </>
      ) : null}

      <div className="ob2-pay-nav">
        {part > 0 ? (
          <Button className="ob2-quiet" variant="ghost" onPress={() => go(part - 1)}>
            <ArrowLeft size={16} aria-hidden /> Voltar
          </Button>
        ) : null}
        {part < parts.length - 1 ? (
          <Button className="ob2-cta" fullWidth onPress={() => go(part + 1)}>
            Próximo: {parts[part + 1]!.title} <ArrowRight size={18} aria-hidden />
          </Button>
        ) : null}
      </div>
      {editing || part === parts.length - 1 ? <StepEnd error={error} footer={footer} /> : null}
    </div>
  )
}
