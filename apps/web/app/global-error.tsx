'use client'

import { StatusPage } from '../components/status/status-page'

/** Falha no próprio layout raiz: precisa do seu próprio html/body. */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  return (
    <html lang="pt-BR">
      <body style={{ margin: 0 }}>
        <title>Algo deu errado | Luminix</title>
        <StatusPage
          kind="error"
          actions={[
            { label: 'Tentar de novo', onClick: retry },
            { label: 'Ir para o início', href: '/' },
          ]}
          footnote={error.digest ? `Código para o suporte: ${error.digest}` : undefined}
        />
      </body>
    </html>
  )
}
