import type { Metadata } from 'next'
import { ClientAreaPreview } from './client-area-preview'

export const metadata: Metadata = {
  title: 'Prévia da área do cliente',
  robots: { index: false, follow: false },
}

/** Rendered inside the admin's client area editor. Content arrives only by postMessage. */
export default function ClientAreaPreviewPage() {
  return <ClientAreaPreview />
}
