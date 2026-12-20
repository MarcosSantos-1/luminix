'use client'

import Script from 'next/script'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { useCookieState } from '../../lib/cookie-consent'
import { META_PIXEL_ID, isAnalyticsPath } from '../../lib/site'

type Fbq = (...args: unknown[]) => void
declare global {
  interface Window {
    fbq?: Fbq
  }
}

/**
 * Pixel da Meta (Instagram e Facebook) das páginas de apresentação do Luminix, para medir os
 * anúncios do próprio Luminix. Mesma regra do Google Analytics: só carrega depois de a pessoa
 * permitir no aviso de cookies e nunca na área da cliente, no painel nem nos sites dos espaços
 * (têm ficha de saúde e dados de terceiros). Sem configuração automática (clique em botão e
 * correspondência avançada ficam desligados): só enviamos PageView e Lead.
 */
export function MetaPixel() {
  const state = useCookieState()
  const pathname = usePathname()
  const active = state === 'all' && isAnalyticsPath(pathname)
  const id = META_PIXEL_ID
  const lastPath = useRef(pathname)

  // The script stays loaded while the visitor moves between pages: pause it outside the pages
  // that are measured, and count the page views of client-side navigation.
  useEffect(() => {
    const moved = lastPath.current !== pathname
    lastPath.current = pathname
    if (!id || !window.fbq) return
    window.fbq('consent', active ? 'grant' : 'revoke')
    if (active && moved) window.fbq('track', 'PageView')
  }, [active, id, pathname])

  // Click on "Criar conta" counts as Lead.
  useEffect(() => {
    if (!id || !active) return
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a')
      const href = link?.getAttribute('href') ?? ''
      if (!href.includes('/cadastro')) return
      window.fbq?.('track', 'Lead')
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [active, id])

  if (!id || !active) return null
  return (
    <Script id="meta-pixel" strategy="afterInteractive">
      {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('set','autoConfig',false,'${id}');fbq('init','${id}');fbq('track','PageView');`}
    </Script>
  )
}
