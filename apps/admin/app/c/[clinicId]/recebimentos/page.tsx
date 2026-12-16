'use client'

import { ArrowLeft } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useClinic } from '@/components/clinic-workspace'
import { ReceiptsSetup } from '@/components/payments/receipts-setup'
import '../onboarding/onboarding.css'
import '../onboarding/surface.css'
import '@/components/payments/receipts.css'

export default function ReceiptsPage() {
  const { clinic, permissions } = useClinic()
  const canManage = permissions.includes('settings:manage')
  const base = `/c/${clinic.share_code || clinic.id}`
  const exit = (className: string) => (
    <Link className={className} href={canManage ? `${base}?secao=financeiro` : base}>
      <ArrowLeft size={18} aria-hidden />
      {canManage ? 'Voltar ao Financeiro' : 'Voltar ao painel'}
    </Link>
  )
  return (
    // Same look as the onboarding, where these choices are first made.
    <main className="ob2" data-surface="glass">
      <div className="ob2-top">
        <div className="ob2-brand-row">
          <Image
            className="ob2-logo"
            src="/brand/logo-letter-white.webp"
            alt="Luminix"
            width={190}
            height={34}
          />
          {exit('ob2-exit')}
        </div>
        <div className="ob2-heading">
          <h1>Recebimentos</h1>
          <p>As mesmas escolhas do cadastro: mude quando quiser e salve.</p>
        </div>
      </div>
      <div className="ob2-board ob2-board-single">
        <div className="ob2-column">
          <div className="ob2-vivid">
            {canManage ? (
              <ReceiptsSetup clinicId={clinic.id} clinicName={clinic.name} />
            ) : (
              <p className="ob2-copy">Só quem gerencia o espaço muda os recebimentos.</p>
            )}
          </div>
          {/* The page is long: the way out is at the end of it too. */}
          {exit('ob2-exit is-wide')}
        </div>
      </div>
    </main>
  )
}
