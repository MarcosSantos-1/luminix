'use client'

import { Button } from '@heroui/react'
import { Check, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'
import { TextAreaField } from '@/components/ui/fields'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import { TagInput, VariablesEditor } from './marketing-kit'
import { effectiveMarketingIdentity, type MarketingBrandResource } from './marketing-identity'
import { Chips, Panel, Poster, display, photoFor } from './marketing-visuals'

export type Brand = {
  voice: string
  audience: string
  wordsUse: string[]
  wordsAvoid: string[]
  hashtags: string[]
  highlights: string[]
  rules: string
  variables: Record<string, string>
  updatedAt: string | null
}

const empty: Brand = {
  voice: '',
  audience: '',
  wordsUse: [],
  wordsAvoid: [],
  hashtags: [],
  highlights: [],
  rules: '',
  variables: {},
  updatedAt: null,
}

const voiceIdeas = [
  'Acolhedora e próxima, como uma amiga',
  'Elegante e sofisticada',
  'Divertida e leve',
  'Técnica e confiável, com explicações',
]

/**
 * Marca: a memória do espaço para criar conteúdo — o que a IA (e quem posta) precisa saber
 * para falar como o espaço. Logo, cores e fotos vêm da vitrine; aqui fica o jeito de falar,
 * para quem, o que destacar e o que nunca fazer, mais variáveis livres.
 */
export function MarketingBrand({
  api,
  clinicName,
  services,
  onEditIdentity,
}: {
  api: ClinicApi
  clinicName: string
  /** Active services, most booked first (to pick highlights). */
  services: string[]
  onEditIdentity?: () => void
}) {
  const resource = useClinicResource<MarketingBrandResource>(api, 'marketing/brand')
  const [brand, setBrand] = useState<Brand | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load fills the form once
    if (resource.data && !brand) setBrand({ ...empty, ...resource.data.brand })
  }, [resource.data, brand])

  if (resource.error && !resource.data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (!resource.data || !brand) return <SettingsSkeleton cards={3} />
  const canManage = resource.data.canManage
  const current = brand
  const set = (patch: Partial<Brand>) => {
    setBrand({ ...current, ...patch })
    setDirty(true)
    setMessage(null)
  }

  async function save() {
    setSaving(true)
    setMessage(null)
    try {
      await api.put('marketing/brand', {
        voice: current.voice.trim(),
        audience: current.audience.trim(),
        wordsUse: current.wordsUse,
        wordsAvoid: current.wordsAvoid,
        hashtags: current.hashtags,
        highlights: current.highlights,
        rules: current.rules.trim(),
        variables: current.variables,
      })
      setDirty(false)
      setMessage({ tone: 'ok', text: 'Memória da marca salva.' })
    } catch {
      setMessage({ tone: 'error', text: 'Não foi possível salvar. Confira os campos.' })
    } finally {
      setSaving(false)
    }
  }

  const parts = [
    ['Tom de voz', current.voice],
    ['Público', current.audience],
    ['Palavras', current.wordsUse.length],
    ['Hashtags', current.hashtags.length],
    ['Destaques', current.highlights.length],
    ['Regras', current.rules],
  ] as const
  const filled = parts.filter(([, value]) => Boolean(value)).length
  const identityKeys = ['marca.nome', 'marca.tipo', 'marca.cor', 'marca.info', 'marca.logo']
  const identityFields = Object.fromEntries(
    Object.entries(current.variables).filter(([key]) => identityKeys.includes(key)),
  )
  const identity = effectiveMarketingIdentity(resource.data, clinicName)
  const highlight = current.highlights[0] ?? services[0] ?? identity.kind

  return (
    <div className="mk-brand">
      <div className="mk-col">
        <Panel title="Jeito de falar" hint="Como o espaço conversa nas legendas e mensagens.">
          <TextAreaField
            label="Tom de voz"
            rows={2}
            maxLength={500}
            placeholder="Ex.: acolhedora e próxima, sem gírias"
            value={current.voice}
            onChange={(voice) => set({ voice })}
          />
          {canManage ? (
            <Chips
              label="Sugestões de tom de voz"
              value={current.voice}
              options={voiceIdeas.map((idea) => ({ id: idea, label: idea }))}
              onChange={(voice) => set({ voice })}
            />
          ) : null}
          <TextAreaField
            label="Para quem você fala"
            rows={2}
            maxLength={500}
            placeholder="Ex.: mulheres de 25 a 45 anos da região, que buscam praticidade"
            value={current.audience}
            onChange={(audience) => set({ audience })}
          />
          <TagInput
            label="Palavras que o espaço usa"
            hint="Expressões da casa, nomes de tratamentos, bordões."
            placeholder="autocuidado"
            value={current.wordsUse}
            disabled={!canManage}
            onChange={(wordsUse) => set({ wordsUse })}
          />
          <TagInput
            label="Palavras para evitar"
            placeholder="barato"
            value={current.wordsAvoid}
            disabled={!canManage}
            onChange={(wordsAvoid) => set({ wordsAvoid })}
          />
        </Panel>

        <Panel title="O que destacar" hint="O que você mais quer vender e o que vai em todo post.">
          <span className="mk-label">Serviços em destaque</span>
          {services.length || current.highlights.length ? (
            <Chips
              multiple
              label="Serviços em destaque"
              disabled={!canManage}
              value={current.highlights}
              options={[...new Set([...current.highlights, ...services.slice(0, 16)])].map(
                (name) => ({ id: name, label: name }),
              )}
              onChange={(name) => {
                const on = current.highlights.includes(name)
                if (!on && current.highlights.length >= 12) return
                set({
                  highlights: on
                    ? current.highlights.filter((item) => item !== name)
                    : [...current.highlights, name],
                })
              }}
            />
          ) : (
            <small className="mk-muted">Cadastre serviços para escolher os destaques.</small>
          )}
          <TagInput
            label="Hashtags fixas"
            prefix="#"
            placeholder="#seuespaco"
            value={current.hashtags}
            disabled={!canManage}
            onChange={(hashtags) => set({ hashtags })}
          />
        </Panel>

        <Panel title="Regras da casa" hint="O que nunca fazer. Vale para a equipe e para a IA.">
          <TextAreaField
            label="Regras da marca"
            rows={3}
            maxLength={1000}
            placeholder="Ex.: não mostrar preço nos stories; não prometer resultado"
            value={current.rules}
            onChange={(rules) => set({ rules })}
          />
          <span className="mk-label">Outros detalhes para lembrar</span>
          <VariablesEditor
            value={Object.fromEntries(
              Object.entries(current.variables).filter(([key]) => !identityKeys.includes(key)),
            )}
            disabled={!canManage}
            onChange={(variables) => set({ variables: { ...variables, ...identityFields } })}
          />
        </Panel>

        {canManage ? (
          <div className="mk-savebar" data-dirty={dirty || undefined}>
            {message ? (
              <span role="status" data-tone={message.tone}>
                {message.text}
              </span>
            ) : (
              <span>{dirty ? 'Alterações não salvas' : 'Tudo salvo'}</span>
            )}
            <Button isDisabled={saving || !dirty} onPress={() => void save()}>
              <Check size={16} aria-hidden /> {saving ? 'Salvando…' : 'Salvar marca'}
            </Button>
          </div>
        ) : null}
      </div>

      <aside className="mk-brand-side">
        <Panel
          title={identity.name}
          hint={identity.kind}
          actions={
            onEditIdentity ? (
              <Button size="sm" variant="secondary" onPress={onEditIdentity}>
                <Pencil size={14} aria-hidden /> Nome, cor e logo
              </Button>
            ) : null
          }
        >
          <Poster
            color={identity.color}
            photo={photoFor(highlight)}
            eyebrow={identity.name}
            title={highlight}
            footer={current.hashtags.slice(0, 3).join(' ')}
          />
          <div className="mk-progress">
            <span className={display.className}>
              {filled}
              <small>/{parts.length}</small>
            </span>
            <p>Quanto mais completo, mais as sugestões parecem suas.</p>
          </div>
          <ul className="mk-checks">
            {parts.map(([label, value]) => (
              <li key={label} data-done={value ? true : undefined}>
                <Check size={13} aria-hidden /> {label}
                <span className="mk-sr">{value ? ' preenchido' : ' pendente'}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </aside>
    </div>
  )
}
