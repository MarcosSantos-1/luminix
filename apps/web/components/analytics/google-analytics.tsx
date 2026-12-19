'use client'

import Script from 'next/script'
import { usePathname } from 'next/navigation'
import { useEffect } from 'react'
import { useCookieState } from '../../lib/cookie-consent'
import { GA_MEASUREMENT_ID, isAnalyticsPath } from '../../lib/site'

type Gtag = (...args: unknown[]) => void
declare global {
  interface Window {
    gtag?: Gtag
    [key: `ga-disable-${string}`]: boolean | undefined
  }
}

/**
 * Google Analytics 4 das páginas de apresentação do Luminix (início, funcionalidades, páginas
 * /para e textos legais). Só carrega depois de a pessoa permitir no aviso de cookies; nunca na
 * área da cliente, no painel nem nos sites dos espaços (têm ficha de saúde e dados de terceiros).
 * Sem sinais do Google e sem personalização de anúncios.
 */
export function GoogleAnalytics() {
  const state = useCookieState()
  const pathname = usePathname()
  const active = state === 'all' && isAnalyticsPath(pathname)
  const id = GA_MEASUREMENT_ID

  // The script stays loaded while the visitor moves between pages: pause the hits outside the
  // pages that are measured.
  useEffect(() => {
    if (!id) return
    window[`ga-disable-${id}`] = !active
  }, [active, id])

  // Clicks that matter for the launch: sign-up buttons and WhatsApp support.
  useEffect(() => {
    if (!id || !active) return
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a')
      const href = link?.getAttribute('href') ?? ''
      if (!link || !href) return
      const kind = href.includes('/cadastro')
        ? 'signup_click'
        : href.includes('wa.me')
          ? 'whatsapp_click'
          : null
      if (!kind) return
      window.gtag?.('event', kind, {
        link_text: link.textContent?.trim().slice(0, 60),
        page_path: window.location.pathname,
        transport_type: 'beacon',
      })
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [active, id])

  // Not even loaded outside the measured pages (a signed-in client area opened with the
  // permission already given must not send a single hit).
  if (!id || !active) return null
  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${id}`}
        strategy="afterInteractive"
      />
      <Script id="ga-init" strategy="afterInteractive">
        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}window.gtag=gtag;gtag('js',new Date());gtag('config','${id}',{allow_google_signals:false,allow_ad_personalization_signals:false,cookie_expires:34128000});`}
      </Script>
    </>
  )
}
