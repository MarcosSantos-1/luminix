'use client'

import Link from 'next/link'
import { useClinic } from '@/components/clinic-workspace'
import { ClientAreaEditor } from '@/components/site-editor/client-area-editor'

export function ClientAreaEditorPage() {
  const { clinic, permissions } = useClinic()
  const ref = clinic.share_code || clinic.id
  const backHref = `/c/${ref}?secao=configuracoes&aba=vitrine`
  if (!permissions.includes('settings:manage') || clinic.status !== 'active')
    return (
      <div className="se-status" role="alert">
        <p>
          {clinic.status !== 'active'
            ? 'Conclua o cadastro do espaço para editar a área do cliente.'
            : 'Seu acesso não permite editar a área do cliente deste espaço.'}
        </p>
        <Link href={backHref}>Voltar ao painel</Link>
      </div>
    )
  return <ClientAreaEditor clinic={clinic} backHref={backHref} />
}
