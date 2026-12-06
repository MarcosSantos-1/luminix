'use client'

import { Button } from '@heroui/react'
import { useState } from 'react'
import { TextInputField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import type { AiInfo, VisualIdentity } from './marketing-engine-model'
import { TagInput } from './marketing-kit'
import { Chips, Panel } from './marketing-visuals'
import './marketing-engine.css'

const choices = [
  ['intensity', 'Intensidade das cores', ['soft:Suaves', 'balanced:Equilibradas', 'vivid:Fortes']],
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
  [
    'sophistication',
    'Sofisticação',
    ['casual:Descontraída', 'balanced:Equilibrada', 'premium:Premium'],
  ],
  ['boldness', 'Ousadia', ['calm:Discreta', 'balanced:Equilibrada', 'bold:Ousada']],
  ['textAmount', 'Texto na arte', ['little:Pouco', 'medium:Médio']],
  ['photos', 'Fotos', ['auto:Automático', 'people:Pessoas', 'details:Detalhes', 'none:Sem foto']],
  ['geometry', 'Formas geométricas', ['little:Poucas', 'medium:Algumas', 'strong:Marcantes']],
] as const

const colors = [
  ['primary', 'Cor principal'],
  ['secondary', 'Cor secundária'],
  ['accent', 'Cor de destaque'],
] as const

const swatches = [
  '#c8135f',
  '#b3231b',
  '#e8590c',
  '#c79f4b',
  '#0c4a3e',
  '#10386b',
  '#3b1a6e',
  '#181b21',
  '#f3e9d6',
  '#ffd9e6',
]

export function MarketingVisualIdentity({ api }: { api: ClinicApi }) {
  const resource = useClinicResource<AiInfo>(api, 'marketing/ai')
  if (resource.error && !resource.data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (!resource.data) return <SettingsSkeleton cards={1} />
  return <Editor api={api} info={resource.data} />
}

/** Only what the owner touches is saved; the rest keeps following the space's own data. */
function Editor({ api, info }: { api: ClinicApi; info: AiInfo }) {
  const [saved, setSaved] = useState<Partial<VisualIdentity>>(info.savedIdentity)
  const [busy, setBusy] = useState(false)
  const value = { ...info.identity, ...saved }
  const set = <K extends keyof VisualIdentity>(key: K, next: VisualIdentity[K]) =>
    setSaved((current) => ({ ...current, [key]: next }))

  async function save(body: Partial<VisualIdentity>) {
    setBusy(true)
    try {
      const clean = Object.fromEntries(
        Object.entries(body).filter(
          ([key, item]) =>
            !['primary', 'secondary', 'accent'].includes(key) ||
            /^#[0-9a-f]{6}$/i.test(String(item)),
        ),
      )
      await api.put('marketing/ai/identity', clean)
      showToast('Identidade visual salva.')
    } catch {
      showToast('Não foi possível salvar agora.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Identidade visual da IA"
      hint="Já vem preenchida com o que está no seu cadastro. Mude só o que quiser."
    >
      <div className="mk-form">
        {colors.map(([key, label]) => (
          <div key={key} className="mke-color">
            <span className="mk-label">{label}</span>
            <div className="mke-swatches" role="radiogroup" aria-label={label}>
              {[...new Set([value[key], ...swatches])].map((color) => (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={value[key] === color}
                  aria-label={color}
                  style={{ background: color }}
                  disabled={!info.canManage}
                  onClick={() => set(key, color)}
                />
              ))}
            </div>
            <TextInputField
              ariaLabel={`${label}: código`}
              value={value[key]}
              maxLength={7}
              isDisabled={!info.canManage}
              onChange={(next) => set(key, next)}
            />
          </div>
        ))}
        {choices.map(([key, label, options]) => (
          <div key={key} className="mk-form">
            <span className="mk-label">{label}</span>
            <Chips
              label={label}
              disabled={!info.canManage}
              value={value[key]}
              options={options.map((option) => {
                const [id, text] = option.split(':') as [string, string]
                return { id, label: text }
              })}
              onChange={(id) => set(key, id)}
            />
          </div>
        ))}
        <span className="mk-label">Estilos preferidos (até 4)</span>
        <Chips
          label="Estilos preferidos"
          multiple
          disabled={!info.canManage}
          value={value.families}
          options={info.families}
          onChange={(id) =>
            set(
              'families',
              value.families.includes(id)
                ? value.families.filter((item) => item !== id)
                : [...value.families, id].slice(-4),
            )
          }
        />
        <TagInput
          label="Nunca usar"
          placeholder="Ex.: dourado, flores, rosa"
          max={12}
          disabled={!info.canManage}
          value={value.avoid}
          onChange={(next) => set('avoid', next)}
        />
        {info.canManage ? (
          <div className="mk-row">
            <Button isDisabled={busy} onPress={() => void save(saved)}>
              Salvar identidade
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setSaved({})
                void save({})
              }}
            >
              Voltar ao automático
            </Button>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}
