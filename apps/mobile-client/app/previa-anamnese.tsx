import { useEffect, useState } from 'react'
import { Platform, View } from 'react-native'
import { previewReady, type AnamnesisPreview } from '@luminix/contracts/anamnesis'
import type { SpaceSummary } from '../src/api'
import { AnamnesisWizard } from '../src/ui/anamnesis-wizard'

// Only the admin may drive the preview.
const origins = [
  'https://app.luminix.beauty',
  'https://admin-xi-snowy.vercel.app',
  ...(__DEV__ ? ['http://localhost:3000'] : []),
]

/**
 * Web only: the real app wizard, framed by the admin to show each screen as the client sees it.
 * Nothing is read or saved.
 */
export default function AnamnesisPreviewScreen() {
  const [config, setConfig] = useState<AnamnesisPreview | null>(null)
  useEffect(() => {
    if (Platform.OS !== 'web') return
    const listen = (event: MessageEvent) => {
      const data = event.data as AnamnesisPreview
      if (origins.includes(event.origin) && data?.type === 'luminix:anamnesis-preview')
        setConfig(data)
    }
    window.addEventListener('message', listen)
    for (const origin of origins) window.parent.postMessage({ type: previewReady }, origin)
    return () => window.removeEventListener('message', listen)
  }, [])
  if (!config) return <View />
  const space = {
    slug: 'previa',
    name: config.spaceName,
    theme: config.theme,
    logoUrl: null,
  } as SpaceSummary

  return (
    <AnamnesisWizard
      key={config.level}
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
  )
}
