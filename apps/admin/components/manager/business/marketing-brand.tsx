'use client'

import { Button } from '@heroui/react'
import { Check, ChevronDown, Palette, Pencil, SlidersHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ColorPicker, isHex } from '@/components/ui/color-picker'
import { TextAreaField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { spaceThemes } from '@/lib/space-theme'
import { QuickModal } from '../quick-modal'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import type { AiInfo, VisualIdentity } from './marketing-engine-model'
import { TagInput, VariablesEditor } from './marketing-kit'
import { effectiveMarketingIdentity, type MarketingBrandResource } from './marketing-identity'
import { Chips, Panel } from './marketing-visuals'
import './marketing-engine.css'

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
  'Técnica e confiável',
]

const colorKeys = [
  ['primary', 'Principal'],
  ['secondary', 'Secundária'],
  ['accent', 'Destaque'],
] as const
type Colors = Pick<VisualIdentity, 'primary' | 'secondary' | 'accent'>

/** Advanced choices: only for who wants them (examples with pictures come later). */
const advanced = [
  [
    'typography',
    'Letra',
    [
      'auto:Automática',
      'serif:Serifada',
      'sans:Moderna',
      'condensed:Condensada',
      'script:Manuscrita',
      'alternative:Alternativa',
    ],
  ],
  ['intensity', 'Intensidade das cores', ['soft:Suaves', 'balanced:Equilibradas', 'vivid:Fortes']],
  [
    'sophistication',
    'Sofisticação',
    ['casual:Descontraída', 'balanced:Equilibrada', 'premium:Premium'],
  ],
  ['boldness', 'Ousadia', ['calm:Discreta', 'balanced:Equilibrada', 'bold:Ousada']],
  ['textAmount', 'Texto na arte', ['little:Pouco', 'medium:Médio']],
  ['photos', 'Fotos', ['auto:Automático', 'people:Pessoas', 'details:Detalhes', 'none:Sem foto']],
  ['geometry', 'Formas', ['little:Poucas', 'medium:Algumas', 'strong:Marcantes']],
] as const

const themeLabel = (id: string) =>
  id === 'rosa' ? 'Rosa' : (spaceThemes.find((item) => item.id === id)?.label ?? id)

const same = (a: Colors, b: Colors) =>
  colorKeys.every(([key]) => a[key].toLowerCase() === b[key].toLowerCase())

/**
 * Marca: as cores (a partir do tema do espaço), o jeito de falar e, recolhido em "Avançado",
 * o resto do que a IA usa. Um único botão salva tudo.
 */
export function MarketingBrand({
  api,
  clinicName,
  services,
  onEditIdentity,
  onSaved,
}: {
  api: ClinicApi
  clinicName: string
  /** Active services, most booked first (to pick highlights). */
  services: string[]
  onEditIdentity?: () => void
  onSaved?: () => void
}) {
  const resource = useClinicResource<MarketingBrandResource>(api, 'marketing/brand')
  const info = useClinicResource<AiInfo>(api, 'marketing/ai')
  if (resource.error && !resource.data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (info.error && !info.data) return <LoadError message={info.error} onRetry={info.reload} />
  if (!resource.data || !info.data) return <SettingsSkeleton cards={3} />
  return (
    <Editor
      api={api}
      resource={resource.data}
      info={info.data}
      clinicName={clinicName}
      services={services}
      onEditIdentity={onEditIdentity}
      onSaved={() => {
        info.reload()
        onSaved?.()
      }}
    />
  )
}

function Editor({
  api,
  resource,
  info,
  clinicName,
  services,
  onEditIdentity,
  onSaved,
}: {
  api: ClinicApi
  resource: MarketingBrandResource
  info: AiInfo
  clinicName: string
  services: string[]
  onEditIdentity?: () => void
  onSaved: () => void
}) {
  const canManage = resource.canManage && info.canManage
  const [brand, setBrand] = useState<Brand>({ ...empty, ...resource.brand })
  const [visual, setVisual] = useState<Partial<VisualIdentity>>(info.savedIdentity)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [colorsOpen, setColorsOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const value: VisualIdentity = { ...info.identity, ...visual }
  const colors: Colors = {
    primary: value.primary,
    secondary: value.secondary,
    accent: value.accent,
  }
  const theme = info.themes.find((item) => same(item, colors))?.id ?? 'custom'
  const identity = effectiveMarketingIdentity(resource, clinicName)

  useEffect(() => {
    if (!dirty) return
    const leave = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', leave)
    return () => window.removeEventListener('beforeunload', leave)
  }, [dirty])

  const setB = (patch: Partial<Brand>) => {
    setBrand((current) => ({ ...current, ...patch }))
    setDirty(true)
  }
  const setV = (patch: Partial<VisualIdentity>) => {
    setVisual((current) => ({ ...current, ...patch }))
    setDirty(true)
  }

  async function save() {
    setSaving(true)
    try {
      // Only what the owner touched is kept; colors are always whole (theme or custom).
      const clean = Object.fromEntries(
        Object.entries(visual).filter(
          ([key, item]) => !['primary', 'secondary', 'accent'].includes(key) || isHex(String(item)),
        ),
      )
      await api.put('marketing/ai/identity', clean)
      await api.put('marketing/brand', {
        voice: brand.voice.trim(),
        audience: brand.audience.trim(),
        wordsUse: brand.wordsUse,
        wordsAvoid: brand.wordsAvoid,
        hashtags: brand.hashtags,
        highlights: brand.highlights,
        rules: brand.rules.trim(),
        variables: visual.primary
          ? { ...brand.variables, 'marca.cor': visual.primary }
          : brand.variables,
      })
      setDirty(false)
      showToast('Marca salva. As próximas artes já usam isso.')
      onSaved()
    } catch {
      showToast('Não foi possível salvar. Confira os campos e tente de novo.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const identityKeys = ['marca.nome', 'marca.tipo', 'marca.cor', 'marca.info', 'marca.logo']
  const identityFields = Object.fromEntries(
    Object.entries(brand.variables).filter(([key]) => identityKeys.includes(key)),
  )

  const checks = [
    ['Nome do espaço', Boolean(brand.variables['marca.nome'])],
    ['Logo', Boolean(identity.logoUrl)],
    ['Tom de voz', Boolean(brand.voice.trim())],
    ['Público', Boolean(brand.audience.trim())],
    ['Serviços em destaque', brand.highlights.length > 0],
    ['Hashtags', brand.hashtags.length > 0],
  ] as const
  const done = checks.filter(([, ok]) => ok).length
  const art = {
    background: `linear-gradient(150deg, ${colors.primary}, ${colors.secondary})`,
    ['--mkb-accent' as string]: colors.accent,
  }

  return (
    <div className="mkb">
      <section className="mkb-hero">
        <div className="mkb-hero-copy">
          <span className="mkb-logo" style={{ background: colors.primary }}>
            {identity.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed or data URL
              <img src={identity.logoUrl} alt="" />
            ) : (
              identity.name.charAt(0)
            )}
          </span>
          <h3>{identity.name}</h3>
          <p>
            {brand.voice.trim() || 'Conte como o espaço fala para as artes saírem com a sua cara.'}
          </p>
          <div className="mkb-meter" aria-label={`Marca ${done} de ${checks.length} completa`}>
            <i style={{ width: `${(done / checks.length) * 100}%` }} />
          </div>
          <ul className="mkb-checks">
            {checks.map(([label, ok]) => (
              <li key={label} data-ok={ok || undefined}>
                {ok ? <Check size={12} aria-hidden /> : null} {label}
              </li>
            ))}
          </ul>
        </div>
        <div className="mkb-mocks" aria-hidden>
          <span className="mkb-mock is-story" style={art}>
            <small>{identity.name}</small>
            <b>Agenda aberta</b>
            <em>Agende já</em>
          </span>
          <span className="mkb-mock is-feed" style={art}>
            <small>Promoção</small>
            <b>20% OFF</b>
            <em>{brand.highlights[0] ?? services[0] ?? 'Seu serviço'}</em>
          </span>
        </div>
      </section>
      <Panel
        title="Cores das artes"
        hint={`Começam pelo tema do espaço (${themeLabel(info.spaceTheme)}). Mudar aqui não muda o site nem o app.`}
        actions={
          onEditIdentity ? (
            <Button size="sm" variant="ghost" onPress={onEditIdentity}>
              <Pencil size={14} aria-hidden /> Nome e logo
            </Button>
          ) : null
        }
      >
        <div className="mkb-themes" role="radiogroup" aria-label="Tema das artes">
          {info.themes.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={theme === item.id}
              disabled={!canManage}
              onClick={() =>
                setV({ primary: item.primary, secondary: item.secondary, accent: item.accent })
              }
            >
              <span className="mkb-dots" aria-hidden>
                <i style={{ background: item.primary }} />
                <i style={{ background: item.secondary }} />
                <i style={{ background: item.accent }} />
              </span>
              <strong>{themeLabel(item.id)}</strong>
              {item.id === info.spaceTheme ? <small>Tema do espaço</small> : null}
              {theme === item.id ? <Check size={15} className="mkb-on" aria-hidden /> : null}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={theme === 'custom'}
            disabled={!canManage}
            onClick={() => setColorsOpen(true)}
          >
            <span className="mkb-dots" aria-hidden>
              <i style={{ background: colors.primary }} />
              <i style={{ background: colors.secondary }} />
              <i style={{ background: colors.accent }} />
            </span>
            <strong>Personalizado</strong>
            <small>
              <SlidersHorizontal size={12} aria-hidden /> Escolher cores
            </small>
            {theme === 'custom' ? <Check size={15} className="mkb-on" aria-hidden /> : null}
          </button>
        </div>
      </Panel>

      <Panel title="Jeito de falar" hint="Como o espaço conversa nas legendas e mensagens.">
        <Chips
          label="Tom de voz"
          disabled={!canManage}
          value={brand.voice}
          options={voiceIdeas.map((idea) => ({ id: idea, label: idea }))}
          onChange={(voice) => setB({ voice })}
        />
        <div className="mkb-pair">
          <TextAreaField
            label="Tom de voz"
            rows={2}
            maxLength={500}
            placeholder="Ex.: acolhedora e próxima, sem gírias"
            value={brand.voice}
            isDisabled={!canManage}
            onChange={(voice) => setB({ voice })}
          />
          <TextAreaField
            label="Para quem você fala"
            rows={2}
            maxLength={500}
            placeholder="Ex.: mulheres de 25 a 45 anos da região"
            value={brand.audience}
            isDisabled={!canManage}
            onChange={(audience) => setB({ audience })}
          />
        </div>
      </Panel>

      <section className="mkb-advanced" data-open={advancedOpen || undefined}>
        <button
          type="button"
          className="mkb-advanced-toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((open) => !open)}
        >
          <SlidersHorizontal size={18} aria-hidden />
          <span>
            <strong>Avançado</strong>
            <small>Estilo, letra, fotos, palavras, hashtags e regras. Opcional.</small>
          </span>
          <ChevronDown size={18} aria-hidden />
        </button>
        {advancedOpen ? (
          <div className="mkb-advanced-body">
            <div className="mkb-grid">
              {advanced.map(([key, label, options]) => (
                <div key={key} className="mk-form">
                  <span className="mk-label">{label}</span>
                  <Chips
                    label={label}
                    disabled={!canManage}
                    value={value[key]}
                    options={options.map((option) => {
                      const [id, text] = option.split(':') as [string, string]
                      return { id, label: text }
                    })}
                    onChange={(id) => setV({ [key]: id })}
                  />
                </div>
              ))}
            </div>
            <span className="mk-label">Estilos preferidos (até 4)</span>
            <Chips
              label="Estilos preferidos"
              multiple
              disabled={!canManage}
              value={value.families}
              options={info.families}
              onChange={(id) =>
                setV({
                  families: value.families.includes(id)
                    ? value.families.filter((item) => item !== id)
                    : [...value.families, id].slice(-4),
                })
              }
            />
            <div className="mkb-pair">
              <TagInput
                label="Nunca usar na arte"
                placeholder="Ex.: dourado, flores"
                max={12}
                disabled={!canManage}
                value={value.avoid}
                onChange={(avoid) => setV({ avoid })}
              />
              <TagInput
                label="Hashtags fixas"
                prefix="#"
                placeholder="#seuespaco"
                value={brand.hashtags}
                disabled={!canManage}
                onChange={(hashtags) => setB({ hashtags })}
              />
              <TagInput
                label="Palavras que o espaço usa"
                placeholder="autocuidado"
                value={brand.wordsUse}
                disabled={!canManage}
                onChange={(wordsUse) => setB({ wordsUse })}
              />
              <TagInput
                label="Palavras para evitar"
                placeholder="barato"
                value={brand.wordsAvoid}
                disabled={!canManage}
                onChange={(wordsAvoid) => setB({ wordsAvoid })}
              />
            </div>
            {services.length || brand.highlights.length ? (
              <>
                <span className="mk-label">Serviços em destaque</span>
                <Chips
                  multiple
                  label="Serviços em destaque"
                  disabled={!canManage}
                  value={brand.highlights}
                  options={[...new Set([...brand.highlights, ...services.slice(0, 16)])].map(
                    (name) => ({ id: name, label: name }),
                  )}
                  onChange={(name) => {
                    const on = brand.highlights.includes(name)
                    if (!on && brand.highlights.length >= 12) return
                    setB({
                      highlights: on
                        ? brand.highlights.filter((item) => item !== name)
                        : [...brand.highlights, name],
                    })
                  }}
                />
              </>
            ) : null}
            <TextAreaField
              label="Regras da marca"
              rows={2}
              maxLength={1000}
              placeholder="Ex.: não mostrar preço nos stories; não prometer resultado"
              value={brand.rules}
              isDisabled={!canManage}
              onChange={(rules) => setB({ rules })}
            />
            <span className="mk-label">Outros detalhes para lembrar</span>
            <VariablesEditor
              value={Object.fromEntries(
                Object.entries(brand.variables).filter(([key]) => !identityKeys.includes(key)),
              )}
              disabled={!canManage}
              onChange={(variables) => setB({ variables: { ...variables, ...identityFields } })}
            />
          </div>
        ) : null}
      </section>

      {canManage ? (
        <div className="mk-savebar" data-dirty={dirty || undefined}>
          <span>{dirty ? 'Alterações não salvas' : 'Tudo salvo'}</span>
          <Button isDisabled={saving || !dirty} onPress={() => void save()}>
            <Check size={16} aria-hidden /> {saving ? 'Salvando…' : 'Salvar marca'}
          </Button>
        </div>
      ) : null}

      {colorsOpen ? (
        <ColorsModal
          initial={colors}
          onClose={() => setColorsOpen(false)}
          onApply={(next) => {
            setV(next)
            setColorsOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}

function ColorsModal({
  initial,
  onClose,
  onApply,
}: {
  initial: Colors
  onClose: () => void
  onApply: (colors: Colors) => void
}) {
  const [colors, setColors] = useState(initial)
  return (
    <QuickModal
      isOpen
      size="lg"
      className="mk-modal"
      onOpenChange={(open) => !open && onClose()}
      title="Personalizar cores"
      subtitle="Arraste ou digite o código exato de cada cor."
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            Cancelar
          </Button>
          <Button onPress={() => onApply(colors)}>
            <Palette size={16} aria-hidden /> Usar estas cores
          </Button>
        </>
      }
    >
      <div className="mkb-colors">
        {colorKeys.map(([key, label]) => (
          <div key={key} className="mk-form">
            <span className="mk-label">{label}</span>
            <ColorPicker
              label={`Cor ${label.toLowerCase()}`}
              value={colors[key]}
              onChange={(hex) => setColors((current) => ({ ...current, [key]: hex }))}
            />
          </div>
        ))}
      </div>
    </QuickModal>
  )
}
