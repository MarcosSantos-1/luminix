'use client'

import { Button } from '@heroui/react'
import { useState } from 'react'
import { TextInputField } from '@/components/ui/fields'
import { spaceThemes } from '@/lib/space-theme'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from '../settings/clinic-api'
import type { Brand } from './marketing-brand'
import { marketingTypes, safeMarketingColor } from './marketing-art'

export type MarketingIdentity = {
  name: string
  kind: string
  theme: string
  logoUrl: string | null
}
export type MarketingBrandResource = {
  brand: Brand
  canManage: boolean
  identity?: MarketingIdentity
}

const kinds: Record<string, string> = {
  estudio: 'Studio',
  studio: 'Studio',
  espaco: 'Espaço',
  salao: 'Salão',
  clinica: 'Clínica',
  spa: 'SPA',
}
const voices = ['Acolhedor', 'Direto', 'Sofisticado']

export function effectiveMarketingIdentity(
  resource: MarketingBrandResource | undefined,
  fallback: string,
) {
  const fields = resource?.brand.variables ?? {}
  return {
    name: fields['marca.nome'] || resource?.identity?.name || fallback,
    kind: fields['marca.tipo'] || kinds[resource?.identity?.kind ?? ''] || 'Espaço',
    color: safeMarketingColor(
      fields['marca.cor'] ||
        spaceThemes.find((item) => item.id === resource?.identity?.theme)?.dark,
    ),
    logoUrl: resource?.identity?.logoUrl,
  }
}

export async function saveMarketingMedia(api: ClinicApi, file: File, title: string) {
  const library = await api.get<{
    folders: { id: string; systemKey: string | null }[]
    canManage: boolean
  }>('library')
  const folder = library.folders.find((entry) => entry.systemKey === 'marketing')
  if (!library.canManage || !folder)
    throw new Error('É preciso ter acesso de edição à pasta Marketing em Mídia.')
  const asset = await api.upload('library_photo', file, folder.id)
  return api.post<{ id: string }>('library/items', {
    folderId: folder.id,
    assetId: asset.id,
    title,
  })
}

export function MarketingIdentityEditor({
  api,
  resource,
  clinicName,
  onClose,
  onSaved,
}: {
  api: ClinicApi
  resource: MarketingBrandResource
  clinicName: string
  onClose: () => void
  onSaved: () => void
}) {
  const initial = effectiveMarketingIdentity(resource, clinicName)
  const [name, setName] = useState(initial.name)
  const [kind, setKind] = useState(initial.kind)
  const [color, setColor] = useState(initial.color)
  const [voice, setVoice] = useState(resource.brand.voice || voices[0])
  const [file, setFile] = useState<File | null>(null)
  const [logoOverride, setLogoOverride] = useState<string | null>(
    resource.brand.variables['marca.logo'] ?? null,
  )
  const [info, setInfo] = useState(resource.brand.variables['marca.info'] ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setSaving(true)
    setError('')
    try {
      const variables = { ...resource.brand.variables }
      const logo = file
        ? (await saveMarketingMedia(api, file, 'Logo do Marketing')).id
        : logoOverride
      setFile(null)
      setLogoOverride(logo)
      delete variables['marca.logo']
      const next = {
        ...variables,
        'marca.nome': name.trim(),
        'marca.tipo': kind,
        'marca.cor': color,
        ...(info.trim() ? { 'marca.info': info.trim() } : {}),
        ...(logo ? { 'marca.logo': logo } : {}),
      }
      if (!info.trim()) delete next['marca.info']
      if (Object.keys(next).length > 40)
        throw new Error('Libere espaço removendo variáveis da marca em Marca e IA.')
      const { audience, wordsUse, wordsAvoid, hashtags, highlights, rules } = resource.brand
      await api.put('marketing/brand', {
        voice,
        audience,
        wordsUse,
        wordsAvoid,
        hashtags,
        highlights,
        rules,
        variables: next,
      })
      onSaved()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível salvar a marca.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && !saving && onClose()}
      title="Sua marca no Marketing"
      subtitle="Confira os dados que vão aparecer nas suas peças."
      footer={
        <>
          <Button variant="secondary" onPress={onClose} isDisabled={saving}>
            Agora não
          </Button>
          <Button onPress={() => void save()} isDisabled={!name.trim() || saving}>
            {saving ? 'Salvando…' : 'Salvar marca'}
          </Button>
        </>
      }
    >
      <div className="mk-plan-form">
        <TextInputField
          label="Nome de divulgação"
          value={name}
          onChange={setName}
          maxLength={100}
        />
        <label className="mk-plan-label">
          Tipo de espaço
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            {marketingTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <label className="mk-plan-label mk-color">
          Cor da marca
          <input type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        </label>
        <label className="mk-plan-label">
          Jeito de falar
          <select value={voice} onChange={(event) => setVoice(event.target.value)}>
            {[...new Set([voice, ...voices])].map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <TextInputField
          label="Informação para as peças (opcional)"
          value={info}
          onChange={setInfo}
          maxLength={120}
          placeholder="Ex.: Atendimento com hora marcada"
        />
        <label className="mk-plan-label">
          Logo exclusivo (opcional)
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        {logoOverride ? (
          <Button
            size="sm"
            variant="ghost"
            onPress={() => {
              setLogoOverride(null)
              setFile(null)
            }}
          >
            Voltar ao logo da vitrine
          </Button>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
      </div>
    </QuickModal>
  )
}
