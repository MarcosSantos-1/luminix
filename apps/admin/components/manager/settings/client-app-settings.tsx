'use client'

import { Smartphone, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { clientThemes } from '@luminix/contracts/client-theme'
import { useClinicApi, useClinicResource } from './clinic-api'
import { SettingsCard, StatusPill } from './settings-kit'

type Data = { clientApp: { theme: string; services: string[] }; siteTheme: string }

/** Vitrine card that opens the client area editor (color and home highlights, live preview). */
export function ClientAppSettings({
  clinicId,
  editorHref,
}: {
  clinicId: string
  editorHref: string
}) {
  const api = useClinicApi(clinicId)
  const resource = useClinicResource<Data>(api, 'client-app')
  const data = resource.data
  const theme = data
    ? clientThemes.find((item) => item.id === (data.clientApp.theme || data.siteTheme))
    : null
  const pinned = data?.clientApp.services.length ?? 0

  return (
    <SettingsCard
      icon={<Smartphone size={20} />}
      title="Área do cliente"
      description="O que suas clientes veem ao entrar para agendar: a cor principal e os serviços que aparecem primeiro."
      badge={
        theme ? (
          <StatusPill tone="info">
            <span
              className="cae-dot"
              style={{ background: `linear-gradient(135deg, ${theme.deep}, ${theme.accent})` }}
              aria-hidden
            />
            {data?.clientApp.theme ? theme.label : 'Igual ao site'}
          </StatusPill>
        ) : null
      }
    >
      <Link href={editorHref} className="site-edit-cta cae-cta">
        <span className="site-edit-icon" aria-hidden>
          <Sparkles size={22} />
        </span>
        <span>
          <strong>Editar área do cliente</strong>
          <small>
            {pinned
              ? `${pinned} ${pinned === 1 ? 'serviço' : 'serviços'} em destaque · veja a prévia na hora`
              : 'Escolha a cor e os destaques e veja a prévia na hora'}
          </small>
        </span>
      </Link>
    </SettingsCard>
  )
}
