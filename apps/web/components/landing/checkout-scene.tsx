'use client'

import { Check, CreditCard, Lock, QrCode, Wallet } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import './checkout-scene.css'

const STEPS = ['Escolhe como pagar', 'Digita o cartão', 'Confirma', 'Pago e lançado'] as const
const STEP_MS = [1800, 2400, 1400, 3600]

/**
 * Illustration of the online payment: the app opens a Stripe Checkout on the space's own account.
 * Fictitious data; the card is Stripe's public test number.
 */
export function CheckoutScene() {
  const [step, setStep] = useState(0)
  const [visible, setVisible] = useState(false)
  const root = useRef<HTMLElement>(null)

  useEffect(() => {
    const element = root.current
    if (!element) return
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.35 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    // Reduced motion: no loop; the tabs below still move between the steps.
    if (!visible || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setTimeout(() => setStep((step + 1) % STEPS.length), STEP_MS[step])
    return () => window.clearTimeout(timer)
  }, [visible, step])

  const typed = step > 0

  return (
    <figure className="ck" ref={root}>
      <div className="ck-window" aria-hidden>
        <div className="ck-summary">
          <span className="ck-merchant">
            <b>BE</b> Bella Estética
          </span>
          <small>Sinal · Limpeza de pele</small>
          <strong>R$ 40,00</strong>
          <p>12/12 às 14h com a Ana</p>
          <span className="ck-powered">
            <Lock size={12} /> Pagamento seguro pela <b>stripe</b>
          </span>
        </div>
        <div className="ck-form">
          {step < 3 ? (
            <>
              <div className="ck-methods">
                <span data-on>
                  <CreditCard size={16} /> Cartão
                </span>
                <span>
                  <QrCode size={16} /> Pix
                </span>
              </div>
              <label>
                Número do cartão
                <span className="ck-input" data-typed={typed}>
                  {typed ? '4242 4242 4242 4242' : '1234 1234 1234 1234'}
                </span>
              </label>
              <div className="ck-row">
                <label>
                  Validade
                  <span className="ck-input" data-typed={typed}>
                    {typed ? '12 / 30' : 'MM / AA'}
                  </span>
                </label>
                <label>
                  CVC
                  <span className="ck-input" data-typed={typed}>
                    {typed ? '123' : 'CVC'}
                  </span>
                </label>
              </div>
              <span className="ck-pay" data-busy={step === 2}>
                {step === 2 ? <i /> : 'Pagar R$ 40,00'}
              </span>
            </>
          ) : (
            <div className="ck-done">
              <span className="ck-check">
                <Check size={30} />
              </span>
              <strong>Pagamento aprovado</strong>
              <p>Seu horário está garantido.</p>
              <span className="ck-entry">
                <Wallet size={16} /> Lançado no Financeiro: + R$ 40,00
              </span>
            </div>
          )}
        </div>
      </div>
      <div className="ck-tabs" role="tablist" aria-label="Etapas do pagamento">
        {STEPS.map((label, position) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={position === step}
            onClick={() => setStep(position)}
          >
            {position + 1}. {label}
          </button>
        ))}
      </div>
      <figcaption>
        A cliente paga no checkout da Stripe, com cartão ou Pix, e o valor cai na conta do espaço.
      </figcaption>
    </figure>
  )
}
