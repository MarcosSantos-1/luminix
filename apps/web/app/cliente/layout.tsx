import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { HoldInstallPrompt } from '../../components/client-app/hold-install-prompt'
import { IdentityChoice } from '../../components/client-app/identity-choice'
import { ClientRoot } from '../../components/client-app/shell'
import './cliente.css'
import './cliente-polish.css'
import './cliente-pages.css'
import './cliente-booking.css'

export const metadata: Metadata = {
  title: { default: 'Área do cliente', template: '%s | Luminix' },
  description: 'Agende, acompanhe seus horários e fale com o seu espaço.',
  robots: { index: false, follow: false },
  // Only the client area keeps the web app files: the iPhone needs them to deliver notifications
  // once the client adds it to the home screen. The sales site has none, so nothing offers it.
  manifest: '/cliente.webmanifest',
  appleWebApp: { capable: true, title: 'Luminix', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // The bars' color follows the space (SafeAreaTint, in the shell); this is the first paint.
  themeColor: '#f3f3f6',
}

export default function ClientLayout({ children }: { children: ReactNode }) {
  return (
    <ClientRoot>
      <HoldInstallPrompt />
      <IdentityChoice />
      {children}
    </ClientRoot>
  )
}
