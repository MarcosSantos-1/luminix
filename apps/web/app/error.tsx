'use client'

import { StatusPage } from '../components/status/status-page'
import { SUPPORT_WHATSAPP_URL } from '../lib/site'

export default function AppError({
  error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  return (
    <StatusPage
      kind="error"
      actions={[
        { label: 'Tentar de novo', onClick: retry },
        { label: 'Ir para o início', href: '/' },
      ]}
      footnote={
        <>
          Se continuar, <a href={SUPPORT_WHATSAPP_URL}>fale com a gente</a>
          {error.digest ? ` e informe o código ${error.digest}.` : '.'}
        </>
      }
    />
  )
}
