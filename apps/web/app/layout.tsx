import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { Figtree, Outfit } from 'next/font/google'

import { CookieNotice } from '../components/legal/cookie-notice'
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { GoogleAnalytics } from '../components/analytics/google-analytics'
import { MetaPixel } from '../components/analytics/meta-pixel'
import { ConnectionWatcher } from '../components/status/connection-watcher'
import { cookieChoiceScript } from '../lib/cookie-consent-boot'
import { SITE_URL } from '../lib/site'
import './globals.css'

const display = Outfit({ subsets: ['latin'], variable: '--font-display', display: 'swap' })
const body = Figtree({ subsets: ['latin'], variable: '--font-body', display: 'swap' })

export const metadata: Metadata = {
  // Resolves relative preview images and canonical links. Indexing stays off by default;
  // the marketing pages turn it on (lib/site.ts → marketingMetadata).
  metadataBase: new URL(SITE_URL),
  title: { default: 'Luminix — Sua clínica, mais simples', template: '%s | Luminix' },
  description: 'Agende, organize, atenda e encante seus clientes em um só lugar.',
  robots: { index: false, follow: false },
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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The script below adds an attribute to <html> before React takes over.
    <html lang="pt-BR" className={`${display.variable} ${body.variable}`} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: cookieChoiceScript }} />
        {children}
        <ConnectionWatcher />
        <CookieNotice />
        <GoogleAnalytics />
        <MetaPixel />
        {/* Vercel: visitas e velocidade, sem cookies e sem identificar a pessoa. */}
        {process.env.NODE_ENV === 'production' && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </body>
    </html>
  )
}
