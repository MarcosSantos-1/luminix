'use client'

import { Button } from '@heroui/react'
import {
  levelNames,
  optionalSteps,
  stepEmoji,
  steps,
  validityChoices,
  type Level,
} from '@luminix/contracts/anamnesis'
import { ClipboardList, Eye, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CheckboxField, SelectField, TextInputField } from '@/components/ui/fields'
import { ToastNotice } from '@/components/ui/toast-notice'
import { AnamnesisPreviewDialog } from './anamnesis-preview'
import { useClinicResource, type ClinicApi } from './clinic-api'
import { SettingsCard } from './settings-kit'

type Extra = { id: string; label: string; kind: 'yesno' | 'text'; required: boolean }
type Settings = {
  level: Level | null
  suggestedLevel: Level
  effectiveLevel: Level
  extra: Extra[]
  hidden?: string[]
  validityMonths?: number
  askDiscovery?: boolean
}

const typeNames: Record<Level, string> = {
  1: 'Básica · cabelo e barbearia',
  2: 'Saúde · unhas, sobrancelhas, depilação, tatuagem',
  3: 'Completa · estética, massagem, quiropraxia',
}

const levelHints: Record<Level, string> = {
  1: 'Foto, contato, sexo, nascimento e alergias.',
  2: 'A básica, mais doenças, medicamentos, gestação e reações.',
  3: 'A de saúde, mais corpo, hábitos, pele, procedimentos e objetivos.',
}

function newId() {
  const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
  return 'x' + Array.from({ length: 8 }, () => letters[Math.floor(Math.random() * 52)]).join('')
}

/** Ficha de anamnese que a cliente responde no app/site antes de agendar (ADR-030). */
export function AnamnesisSettings({ api, clinicName }: { api: ClinicApi; clinicName: string }) {
  const resource = useClinicResource<Settings>(api, 'settings/anamnesis')
  const [level, setLevel] = useState<string>('auto')
  const [extra, setExtra] = useState<Extra[]>([])
  const [hidden, setHidden] = useState<string[]>([])
  const [validity, setValidity] = useState('6')
  const [discovery, setDiscovery] = useState(true)
  const [previewing, setPreviewing] = useState(false)
  const theme = useClinicResource<{ clientApp?: { theme?: string } }>(api, 'client-app').data
    ?.clientApp?.theme
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const data = resource.data
  useEffect(() => {
    if (!data) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- form starts from the server copy
    setLevel(data.level ? String(data.level) : 'auto')
    setExtra(data.extra ?? [])
    setHidden(data.hidden ?? [])
    setValidity(String(data.validityMonths ?? 6))
    setDiscovery(data.askDiscovery ?? true)
  }, [data])
  if (!data) return null

  const chosen = (level === 'auto' ? data.suggestedLevel : Number(level)) as Level
  const standard = steps.filter((step) => step.level <= chosen)
  const valid = extra.every((item) => item.label.trim().length >= 2)

  async function save() {
    if (!valid) return
    setSaving(true)
    try {
      await api.put('settings/anamnesis', {
        level: level === 'auto' ? null : Number(level),
        extra: extra.map((item) => ({ ...item, label: item.label.trim() })),
        hidden,
        validityMonths: Number(validity),
        askDiscovery: discovery,
      })
      setNotice({ kind: 'success', text: 'Ficha de anamnese salva.' })
      resource.reload()
    } catch {
      setNotice({ kind: 'error', text: 'Não foi possível salvar a ficha.' })
    } finally {
      setSaving(false)
    }
  }

  const update = (id: string, patch: Partial<Extra>) =>
    setExtra((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)))

  return (
    <SettingsCard
      icon={<ClipboardList size={20} />}
      title="Ficha de anamnese"
      description="O que a cliente responde no app ou no site antes do primeiro agendamento."
      help={{
        title: 'Como funcionam os níveis?',
        text: 'As fichas são padrão do Luminix e cada uma inclui a anterior. A cliente que já tem a ficha da conta só responde o que falta. Foto, contato, dados básicos, alergias, gestação e condições de atenção não podem ser desligados. As suas perguntas aparecem como uma etapa a mais, antes do aceite.',
      }}
      badge={
        <Button size="sm" onPress={() => void save()} isDisabled={!valid || saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      }
    >
      <ToastNotice
        message={notice?.text}
        kind={notice?.kind ?? 'success'}
        onShown={() => setNotice(null)}
      />
      <SelectField
        label="Tipo de ficha"
        value={level}
        onChange={setLevel}
        options={[
          {
            id: 'auto',
            label: `Recomendada pelos serviços (hoje: ${levelNames[data.suggestedLevel]})`,
          },
          ...([1, 2, 3] as Level[]).map((item) => ({
            id: String(item),
            label: typeNames[item],
          })),
        ]}
        description={levelHints[chosen]}
      />
      <h4 className="settings-subtitle">Etapas desta ficha</h4>
      <div className="anamnesis-steps">
        {standard.map((step) => {
          const optional = optionalSteps.includes(step.id)
          return (
            <CheckboxField
              key={step.id}
              isSelected={!optional || !hidden.includes(step.id)}
              isDisabled={!optional}
              onChange={(on) =>
                setHidden((list) => (on ? list.filter((id) => id !== step.id) : [...list, step.id]))
              }
              label={`${stepEmoji[step.id] ?? ''} ${step.title}`}
            />
          )
        })}
      </div>
      <SelectField
        label="Pedir para atualizar"
        value={validity}
        onChange={setValidity}
        options={validityChoices.map((months) => ({
          id: String(months),
          label: months ? `A cada ${months} meses` : 'Nunca automaticamente',
        }))}
        description="Vencido o prazo, a cliente confirma as respostas antes de agendar de novo."
      />
      <CheckboxField
        isSelected={discovery}
        onChange={setDiscovery}
        label={`Perguntar "Como você descobriu ${clinicName}?"`}
        description="Perguntado uma vez a cada cliente nova do app ou do site."
      />
      <Button size="sm" variant="secondary" onPress={() => setPreviewing(true)}>
        <Eye size={14} aria-hidden /> Ver como fica no app e no site
      </Button>
      {previewing ? (
        <AnamnesisPreviewDialog
          config={{
            level: chosen,
            hidden,
            extra: extra.filter((item) => item.label.trim().length >= 2),
            spaceName: clinicName,
            theme: theme || 'luminix',
            askDiscovery: discovery,
          }}
          onClose={() => setPreviewing(false)}
        />
      ) : null}

      <h4 className="settings-subtitle">Perguntas extras do espaço</h4>
      {extra.map((item) => (
        <div key={item.id} className="manager-form-grid anamnesis-extra">
          <TextInputField
            label="Pergunta"
            value={item.label}
            maxLength={160}
            onChange={(label) => update(item.id, { label })}
            placeholder="Ex.: Usa lente de contato?"
          />
          <SelectField
            label="Resposta"
            value={item.kind}
            onChange={(kind) => update(item.id, { kind: kind as Extra['kind'] })}
            options={[
              { id: 'yesno', label: 'Sim ou não' },
              { id: 'text', label: 'Texto livre' },
            ]}
          />
          <CheckboxField
            isSelected={item.required}
            onChange={(required) => update(item.id, { required })}
            label="Obrigatória"
          />
          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            aria-label="Remover pergunta"
            onPress={() => setExtra((list) => list.filter((other) => other.id !== item.id))}
          >
            <Trash2 size={15} />
          </Button>
        </div>
      ))}
      {extra.length < 10 ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() =>
            setExtra((list) => [
              ...list,
              { id: newId(), label: '', kind: 'yesno', required: false },
            ])
          }
        >
          <Plus size={14} aria-hidden /> Adicionar pergunta
        </Button>
      ) : null}
    </SettingsCard>
  )
}
