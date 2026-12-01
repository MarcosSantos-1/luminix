import type { Metadata } from 'next'
import { StatusPage } from '@/components/status/status-page'

export const metadata: Metadata = { title: 'Página não encontrada | Luminix' }

export default function NotFoundPage() {
  return (
    <StatusPage
      kind="not-found"
      text="O endereço pode ter mudado ou não existir mais no painel. Volte ao painel e siga de lá."
      actions={[{ label: 'Voltar ao painel', href: '/' }]}
    />
  )
}
