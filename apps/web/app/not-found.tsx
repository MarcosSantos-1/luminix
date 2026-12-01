import type { Metadata } from 'next'
import { StatusPage } from '../components/status/status-page'

export const metadata: Metadata = { title: 'Página não encontrada' }

export default function NotFoundPage() {
  return (
    <StatusPage
      kind="not-found"
      actions={[
        { label: 'Ir para o início', href: '/' },
        { label: 'Sou cliente de um espaço', href: '/acesso' },
      ]}
    />
  )
}
