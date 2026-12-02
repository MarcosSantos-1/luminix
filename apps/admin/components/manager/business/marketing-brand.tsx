'use client'

import { Button } from '@heroui/react'
import {
  Brain,
  Check,
  MessageSquareQuote,
  Palette,
  ShieldCheck,
  Star,
  Variable,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { TextAreaField } from '@/components/ui/fields'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsCard, SettingsSkeleton } from '../settings/settings-kit'
import { TagInput, VariablesEditor } from './marketing-kit'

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
  'Divertida, com emojis',
  'Técnica e confiável, com explicações',
]

/**
 * Marca e IA: a memória do espaço para criar conteúdo — o que a IA (e quem posta) precisa saber
 * para falar como o espaço. Logo, cores e fotos vêm da vitrine; aqui fica o jeito de falar,
 * para quem, o que destacar e o que nunca fazer, mais variáveis livres.
 */
export function MarketingBrand({
  api,
  services,
  onOpenShowcase,
  onEditIdentity,
}: {
  api: ClinicApi
  /** Active services, most booked first (to pick highlights). */
  services: string[]
  onOpenShowcase?: () => void
  onEditIdentity?: () => void
}) {
  const resource = useClinicResource<{ brand: Brand; canManage: boolean }>(api, 'marketing/brand')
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

  const filled = [
    current.voice,
    current.audience,
    current.wordsUse.length,
    current.hashtags.length,
    current.highlights.length,
    current.rules,
  ].filter(Boolean).length
  const identityKeys = ['marca.nome', 'marca.tipo', 'marca.cor', 'marca.info', 'marca.logo']
  const identity = Object.fromEntries(
    Object.entries(current.variables).filter(([key]) => identityKeys.includes(key)),
  )

  return (
    <div className="mk-brand">
      <div className="mk-brand-intro">
        <span className="mk-brand-icon" aria-hidden>
          <Brain size={22} />
        </span>
        <span>
          <strong>A memória que a IA usa para criar no seu estilo</strong>
          <small>
            Quanto mais completa, mais as artes e legendas parecem suas. Vale também como guia para
            quem posta pela equipe. {filled}/6 partes preenchidas.
          </small>
        </span>
      </div>

      <SettingsCard
        icon={<Palette size={20} />}
        title="Identidade visual"
        description="Personalize o nome, a cor e o logo que aparecem nas suas peças."
        badge={
          onEditIdentity ? (
            <Button size="sm" variant="secondary" onPress={onEditIdentity}>
              Personalizar marca
            </Button>
          ) : onOpenShowcase ? (
            <Button size="sm" variant="secondary" onPress={onOpenShowcase}>
              Abrir vitrine
            </Button>
          ) : null
        }
      >
        <p className="settings-muted">
          {identity['marca.nome'] || 'Use a identidade da vitrine como ponto de partida.'}
        </p>
      </SettingsCard>

      <SettingsCard
        icon={<MessageSquareQuote size={20} />}
        title="Jeito de falar"
        description="Como o espaço conversa com as clientes nas legendas e mensagens."
      >
        <TextAreaField
          label="Tom de voz"
          rows={3}
          maxLength={500}
          placeholder="Ex.: acolhedora e próxima, sem gírias, com poucos emojis"
          value={current.voice}
          onChange={(voice) => set({ voice })}
        />
        {canManage && !current.voice ? (
          <div className="biz-chips mk-suggest">
            {voiceIdeas.map((idea) => (
              <button key={idea} type="button" onClick={() => set({ voice: idea })}>
                {idea}
              </button>
            ))}
          </div>
        ) : null}
        <TextAreaField
          label="Para quem você fala"
          rows={3}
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
      </SettingsCard>

      <SettingsCard
        icon={<Star size={20} />}
        title="O que destacar"
        description="Os serviços que mais quer vender e as hashtags que vão em todo post."
      >
        <span className="mk-label">Serviços em destaque</span>
        <div className="mk-pills" role="group" aria-label="Serviços em destaque">
          {[...new Set([...current.highlights, ...services.slice(0, 16)])].map((name) => {
            const on = current.highlights.includes(name)
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                disabled={!canManage || (!on && current.highlights.length >= 12)}
                onClick={() =>
                  set({
                    highlights: on
                      ? current.highlights.filter((item) => item !== name)
                      : [...current.highlights, name],
                  })
                }
              >
                {on ? <Check size={14} aria-hidden /> : null} {name}
              </button>
            )
          })}
          {services.length === 0 && current.highlights.length === 0 ? (
            <small className="settings-muted">Cadastre serviços para escolher os destaques.</small>
          ) : null}
        </div>
        <TagInput
          label="Hashtags fixas"
          prefix="#"
          placeholder="#seuespaco"
          value={current.hashtags}
          disabled={!canManage}
          onChange={(hashtags) => set({ hashtags })}
        />
      </SettingsCard>

      <SettingsCard
        icon={<ShieldCheck size={20} />}
        title="Regras"
        description="O que a IA nunca deve fazer. Ela segue antes de qualquer outra coisa."
      >
        <TextAreaField
          label="Regras da marca"
          rows={4}
          maxLength={1000}
          placeholder="Ex.: nunca mostrar preço nos stories; não prometer resultado; sempre citar que o horário é com agendamento"
          value={current.rules}
          onChange={(rules) => set({ rules })}
        />
      </SettingsCard>

      <SettingsCard
        icon={<Variable size={20} />}
        title="Variáveis"
        description="Detalhes livres que a IA lembra ao criar: paleta, cenário, tipo de modelo, frase de assinatura…"
      >
        <VariablesEditor
          value={Object.fromEntries(
            Object.entries(current.variables).filter(([key]) => !identityKeys.includes(key)),
          )}
          disabled={!canManage}
          onChange={(variables) => set({ variables: { ...variables, ...identity } })}
        />
      </SettingsCard>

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
            <Check size={16} aria-hidden /> {saving ? 'Salvando…' : 'Salvar memória'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
