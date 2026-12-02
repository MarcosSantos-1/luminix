'use client'

import { Button } from '@heroui/react'
import { useState } from 'react'
import { SelectField, TextInputField } from '@/components/ui/fields'
import { spaceThemes } from '@/lib/space-theme'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from '../settings/clinic-api'
import type { Brand } from './marketing-brand'
import { marketingTypes, safeMarketingColor } from './marketing-art'
import { PhotoDrop } from './marketing-kit'
import { Chips, Poster, photos } from './marketing-visuals'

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
const swatches = [
  ...new Set(['#943963', '#c2255c', '#a8452f', ...spaceThemes.map((item) => item.dark as string)]),
]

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
  const [hex, setHex] = useState('')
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
      size="lg"
      className="mk-modal"
      onOpenChange={(open) => !open && !saving && onClose()}
      title="Sua marca no Marketing"
      subtitle="É o que aparece nas peças. A prévia muda enquanto você escolhe."
      footer={
        <>
          <Button variant="secondary" onPress={onClose} isDisabled={saving}>
            Cancelar
          </Button>
          <Button onPress={() => void save()} isDisabled={!name.trim() || saving}>
            {saving ? 'Salvando…' : 'Salvar marca'}
          </Button>
        </>
      }
    >
      <div className="mk-planner">
        <div className="mk-form">
          <TextInputField
            label="Nome de divulgação"
            value={name}
            onChange={setName}
            maxLength={100}
          />
          <SelectField
            label="Tipo de espaço"
            value={kind}
            onChange={setKind}
            options={[...new Set([kind, ...marketingTypes])].map((item) => ({
              id: item,
              label: item,
            }))}
          />
          <span className="mk-label">Cor da marca</span>
          <div className="mk-swatches" role="radiogroup" aria-label="Cor da marca">
            {[...new Set([color, ...swatches])].map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={color === item}
                aria-label={`Cor ${item}`}
                style={{ background: item }}
                onClick={() => setColor(item)}
              />
            ))}
          </div>
          <TextInputField
            label="Outra cor (código)"
            value={hex}
            maxLength={7}
            placeholder="#943963"
            onChange={(value) => {
              setHex(value)
              const next = value.startsWith('#') ? value : `#${value}`
              if (/^#[0-9a-f]{6}$/i.test(next)) setColor(next.toLowerCase())
            }}
          />
          <span className="mk-label">Jeito de falar</span>
          <Chips
            label="Jeito de falar"
            value={voice}
            options={[...new Set([voice, ...voices])].map((item) => ({ id: item, label: item }))}
            onChange={setVoice}
          />
          <TextInputField
            label="Informação para as peças (opcional)"
            value={info}
            onChange={setInfo}
            maxLength={120}
            placeholder="Ex.: Atendimento com hora marcada"
          />
          <PhotoDrop
            label="Logo exclusivo (opcional)"
            file={file ?? undefined}
            onChange={(value) => setFile(value ?? null)}
          />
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
          {error ? (
            <p className="apt-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="mk-plan-preview">
          <Poster
            color={color}
            photo={photos.room}
            eyebrow={name || clinicName}
            title={`${kind} que cuida de você`}
            footer={info}
          />
          <small className="mk-muted">Exemplo de peça</small>
        </div>
      </div>
    </QuickModal>
  )
}
