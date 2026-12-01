'use client'

import { StatusPage } from '../../../components/status/status-page'

export default function ClinicError({ retry }: { retry: () => void }) {
  return (
    <StatusPage
      kind="error"
      title="Não conseguimos abrir este espaço agora."
      text="Pode ser uma instabilidade rápida. Tente de novo em instantes para ver os serviços e horários."
      actions={[
        { label: 'Tentar de novo', onClick: retry },
        { label: 'Orientações para clientes', href: '/acesso' },
      ]}
    />
  )
}
