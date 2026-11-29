'use client'

import { Button } from '@heroui/react'
import { levelNames, steps, type Level } from '@luminix/contracts/anamnesis'
import { ClipboardList, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CheckboxField, SelectField, TextInputField } from '@/components/ui/fields'
import { ToastNotice } from '@/components/ui/toast-notice'
import { useClinicResource, type ClinicApi } from './clinic-api'
import { SettingsCard } from './settings-kit'

type Extra = { id: string; label: string; kind: 'yesno' | 'text'; required: boolean }
type Settings = {
  level: Level | null
  suggestedLevel: Level
  effectiveLevel: Level
  extra: Extra[]
}

const levelHints: Record<Level, string> = {
  1: 'Foto, sexo, nascimento e alergias. Salões e barbearias.',
  2: '+ doenças, medicamentos, gestação e reações. Unhas, sobrancelhas, depilação, tatuagem.',
  3: '+ corpo, hábitos, pele, procedimentos e objetivos. Estética, massagem, quiropraxia.',
}

function newId() {
  const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
  return 'x' + Array.from({ length: 8 }, () => letters[Math.floor(Math.random() * 52)]).join('')
}

/** Ficha de anamnese que a cliente responde no app/site antes de agendar (ADR-030). */
export function AnamnesisSettings({ api }: { api: ClinicApi }) {
  const resource = useClinicResource<Settings>(api, 'settings/anamnesis')
  const [level, setLevel] = useState<string>('auto')
  const [extra, setExtra] = useState<Extra[]>([])
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const data = resource.data
  useEffect(() => {
    if (!data) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- form starts from the server copy
    setLevel(data.level ? String(data.level) : 'auto')
    setExtra(data.extra ?? [])
  }, [data])
  if (!data) return null

  const chosen = (level === 'auto' ? data.suggestedLevel : Number(level)) as Level
  const asked = steps.filter((step) => step.level <= chosen)
  const valid = extra.every((item) => item.label.trim().length >= 2)

  async function save() {
    if (!valid) return
    setSaving(true)
    try {
      await api.put('settings/anamnesis', {
        level: level === 'auto' ? null : Number(level),
        extra: extra.map((item) => ({ ...item, label: item.label.trim() })),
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
        text: 'Cada nível inclui o anterior. A cliente que já tem a ficha da conta só responde o que falta. Fichas de saúde (II e III) vencem em 1 ano. As perguntas extras aparecem como uma etapa a mais, só no seu espaço.',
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
        label="Nível da ficha"
        value={level}
        onChange={setLevel}
        options={[
          {
            id: 'auto',
            label: `Automático pelos serviços (hoje: ${levelNames[data.suggestedLevel]})`,
          },
          ...([1, 2, 3] as Level[]).map((item) => ({
            id: String(item),
            label: `Nível ${'I'.repeat(item)} · ${levelNames[item]}`,
          })),
        ]}
        description={levelHints[chosen]}
      />
      <p className="settings-muted">
        A cliente verá {asked.length} etapas: {asked.map((step) => step.title).join(' · ')}
        {extra.length ? ' · Perguntas do espaço' : ''}.
      </p>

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
