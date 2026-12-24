'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { saveCookieChoice, useCookieState } from '../../lib/cookie-consent'
import { GA_MEASUREMENT_ID, META_PIXEL_ID, isAnalyticsPath } from '../../lib/site'

/**
 * Cookie notice. On the presentation pages (where Google Analytics can run) it asks, with the
 * two answers side by side; everywhere else it only informs about the essentials.
 */
export function CookieNotice() {
  const state = useCookieState()
  const pathname = usePathname()
  // 'pending' is the server HTML: waiting for the browser would make this the last thing painted.
  if (state !== 'none' && state !== 'pending') return null
  const asks = Boolean(GA_MEASUREMENT_ID || META_PIXEL_ID) && isAnalyticsPath(pathname)
  return (
    <aside
      className="cookie-notice"
      aria-label="Aviso de cookies"
      data-pending={state === 'pending' || undefined}
      data-nosnippet
    >
      <p>
        {asks ? (
          <>
            Usamos cookies essenciais para o site funcionar. Se você permitir, também usamos o
            Google Analytics e o Pixel da Meta para entender como o site é usado e medir os anúncios
            do Luminix.{' '}
          </>
        ) : (
          <>
            Usamos só cookies essenciais para você entrar e o site funcionar. Nada de
            publicidade.{' '}
          </>
        )}
        <Link href="/cookies">Saiba mais</Link>
      </p>
      {asks ? (
        <div className="cookie-notice-actions">
          <button type="button" className="ghost" onClick={() => saveCookieChoice('essential')}>
            Só essenciais
          </button>
          <button type="button" onClick={() => saveCookieChoice('all')}>
            Permitir
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => saveCookieChoice('essential')}>
          Entendi
        </button>
      )}
    </aside>
  )
}
