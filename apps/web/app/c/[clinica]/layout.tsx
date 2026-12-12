import type { Viewport } from 'next'
import type { ReactNode } from 'react'
import { SafeAreaTint } from '../../../components/safe-area-tint'
import './clinic.css'

// The page extends under the iPhone's top and bottom bars (no white safe-area edges).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function ClinicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SafeAreaTint />
      {children}
    </>
  )
}
