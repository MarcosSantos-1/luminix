'use client'

import { StatusPage } from '@/components/status/status-page'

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
        { label: 'Voltar ao painel', href: '/' },
      ]}
      footnote={error.digest ? `Código para o suporte: ${error.digest}` : undefined}
    />
  )
}
