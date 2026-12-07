'use client'

import { useEffect } from 'react'
import { Check, Smartphone } from 'lucide-react'

export function BackToApp({ target, paid }: { target: string; paid: boolean }) {
  useEffect(() => {
    window.location.replace(target)
  }, [target])
  return (
    <main className="gift">
      <section className="gift-card gift-closed">
        {paid ? <Check size={26} aria-hidden /> : <Smartphone size={26} aria-hidden />}
        <h1>{paid ? 'Pagamento enviado' : 'Pagamento não concluído'}</h1>
        <p>Voltando para o app do Luminix…</p>
        <a className="gift-button" href={target}>
          Voltar para o app
        </a>
      </section>
    </main>
  )
}
