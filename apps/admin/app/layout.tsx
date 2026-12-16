import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import './perf-lite.css'
import { InstallPromptListener } from '@/components/install-prompt-listener'
import { AppToastProvider } from '@/components/app-toast-provider'
import { StaffProvider } from '@/components/staff-provider'
import { ConnectionWatcher } from '@/components/status/connection-watcher'
import { spaceThemeBootScript } from '@/lib/space-theme'
import { perfBootScript } from '@/lib/performance'

export const metadata: Metadata = {
  title: 'Luminix — Sua clínica, mais simples',
  description: 'Configure sua clínica e simplifique sua rotina com o Luminix.',
  generator: 'v0.app',
  icons: {
    // Browser tab: rounded and zoomed on the letter (appLogo.png). Phones get the full square art.
    icon: [
      { url: '/brand/favicon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/brand/favicon-48.png', type: 'image/png', sizes: '48x48' },
      { url: '/brand/favicon-64.png', type: 'image/png', sizes: '64x64' },
      { url: '/brand/favicon-96.png', type: 'image/png', sizes: '96x96' },
      { url: '/brand/app-icon-192.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: [{ url: '/brand/apple-touch-icon.png', type: 'image/png', sizes: '180x180' }],
  },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#9c0f55',
  viewportFit: 'cover',
  userScalable: true,
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className="bg-background" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: spaceThemeBootScript }} />
        <script dangerouslySetInnerHTML={{ __html: perfBootScript }} />
      </head>
      <body className="antialiased">
        <StaffProvider>
          {children}
          <AppToastProvider />
        </StaffProvider>
        <ConnectionWatcher />
        <InstallPromptListener />
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
