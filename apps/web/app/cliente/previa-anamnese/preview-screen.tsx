'use client'

import { useEffect, useState } from 'react'
import { previewReady, type AnamnesisPreview } from '@luminix/contracts/anamnesis'
import { AnamnesisWizard } from '../../../components/client-app/anamnesis-wizard'
import type { SpaceSummary } from '../../../lib/client-app/types'

/** Nothing is saved: the screens follow what the admin sends. */
export function AnamnesisPreviewScreen({ origins }: { origins: string[] }) {
  const [config, setConfig] = useState<AnamnesisPreview | null>(null)
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      const data = event.data as AnamnesisPreview
      if (origins.includes(event.origin) && data?.type === 'luminix:anamnesis-preview')
        setConfig(data)
    }
    window.addEventListener('message', listen)
    for (const origin of origins) window.parent.postMessage({ type: previewReady }, origin)
    return () => window.removeEventListener('message', listen)
  }, [origins])
  if (!config) return null
  const space = {
    slug: 'previa',
    code: null,
    name: config.spaceName,
    theme: config.theme,
    logoUrl: null,
  } as SpaceSummary

  return (
    <div className="ca ca-flow" data-theme={config.theme}>
      <div className="ca-flow-card">
        <AnamnesisWizard
          // A new screen starts clean; answers tried on one screen stay on it.
          key={`${config.level}`}
          preview={config.step}
          mode="new"
          level={config.level}
          initial={null}
          space={space}
          saving={false}
          error=""
          extra={config.extra}
          hidden={config.hidden}
          discovery={config.askDiscovery ? config.spaceName : null}
          account={{ name: 'Maria Cliente', phone: '(11) 98888-7777', email: '' }}
          onContact={async () => null}
          onSave={() => undefined}
        />
      </div>
    </div>
  )
}
