'use client'

import { Button } from '@heroui/react'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { downloadMarketingArt, loadMarketingLogo, readMarketingArt } from './marketing-art'

export function MarketingArtAction({
  title,
  variables,
  url,
  logoUrl,
}: {
  title: string
  variables?: Record<string, string>
  url?: string | null
  logoUrl?: string | null
}) {
  const art = variables && readMarketingArt(variables)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!art && !url) return null

  async function save() {
    setBusy(true)
    setFailed(false)
    try {
      if (url) {
        const link = document.createElement('a')
        link.href = url
        link.download = title + '.webp'
        link.click()
      } else if (art) {
        const logo = await loadMarketingLogo(logoUrl)
        try {
          downloadMarketingArt(art, undefined, logo)
        } finally {
          logo?.close()
        }
      }
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => void save()}>
      <Download size={15} aria-hidden />
      {busy ? 'Preparando…' : failed ? 'Tentar baixar novamente' : 'Baixar arte'}
    </Button>
  )
}
