'use client'

import { Button, Label, Switch } from '@heroui/react'
import { House } from 'lucide-react'
import { useState } from 'react'
import { MoneyField } from '@/components/ui/fields'
import type { ClinicApi } from '../settings/clinic-api'
import { SettingsCard, ToggleRow } from '../settings/settings-kit'
import type { HomeService } from './catalog-model'
import { money, moneyInput, parseMoney } from './format'
import './business.css'

const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

/**
 * Home visits: on/off, travel fee and weekdays. Which services go is set in each service.
 * Shown in Serviços and, compact, in Configurações → Rotina: both read and save the same setting.
 */
export function HomeServiceCard({
  api,
  value,
  services,
  onSaved,
  compact = false,
  teamNote,
}: {
  api: ClinicApi
  value: HomeService
  /** How many active services are marked as done at home. */
  services: number
  onSaved: (message: string) => void
  /** Rotina: one short card with the switch in the header. */
  compact?: boolean
  /** Rotina, team of more than one: who goes is marked in Equipe. */
  teamNote?: string
}) {
  const [enabled, setEnabled] = useState(value.enabled)
  const [days, setDays] = useState(value.days)
  const [fee, setFee] = useState(value.feeCents ? moneyInput(value.feeCents) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const feeCents = fee.trim() ? parseMoney(fee) : 0
  const dirty =
    enabled !== value.enabled ||
    feeCents !== value.feeCents ||
    [...days].sort().join() !== [...value.days].sort().join()

  async function save() {
    if (enabled && !days.length) return setError('Escolha ao menos um dia.')
    if (feeCents == null || feeCents > 1_000_000) return setError('Confira o valor da taxa.')
    setSaving(true)
    setError('')
    try {
      await api.put('home-service', { enabled, feeCents, days })
      onSaved(enabled ? 'Atendimento em domicílio salvo.' : 'Atendimento em domicílio desligado.')
    } catch {
      setError('Não foi possível salvar. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  const dayPicker = (
    <div
      className={compact ? 'svc-durations home-days-compact' : 'svc-durations'}
      role="group"
      aria-label="Dias em domicílio"
    >
      <span>{compact ? 'Dias' : 'Dias em que você atende fora'}</span>
      <div>
        {weekdays.map((label, day) => (
          <button
            key={label}
            type="button"
            role="checkbox"
            aria-checked={days.includes(day)}
            disabled={!value.canManage}
            onClick={() =>
              setDays((current) =>
                current.includes(day) ? current.filter((item) => item !== day) : [...current, day],
              )
            }
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
  const footer = (
    <>
      {error ? <p role="alert">{error}</p> : null}
      {value.canManage && dirty ? (
        <Button size="sm" onPress={() => void save()} isDisabled={saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      ) : null}
    </>
  )

  if (compact)
    return (
      <SettingsCard
        icon={<House size={20} />}
        title="Atendimento em domicílio"
        description={
          value.enabled
            ? `Ligado · ${services} ${services === 1 ? 'serviço' : 'serviços'} em casa · ${value.feeCents ? `taxa de ${money(value.feeCents)}` : 'sem taxa'}. Todo pedido em casa chega para você aprovar.`
            : 'A cliente escolhe “Na minha casa” e informa o endereço. Todo pedido em casa chega para você aprovar.'
        }
        help={{
          title: 'Como funciona?',
          text: (
            <>
              Ligue e escolha os dias em que você sai para atender. A taxa de deslocamento é somada
              ao valor do serviço. Em Serviços, marque quais podem ser feitos em casa. O pedido
              entra na Agenda como “Aguardando aprovação” até você aprovar.
              {teamNote ? ` ${teamNote}` : ''}
            </>
          ),
        }}
        badge={
          <Switch
            isSelected={enabled}
            onChange={setEnabled}
            isDisabled={!value.canManage}
            aria-label="Atendo na casa da cliente"
          >
            <Switch.Content>
              <Label className="sr-only">Atendo na casa da cliente</Label>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Content>
          </Switch>
        }
        className="home-service-compact"
      >
        {enabled ? (
          <div className="home-compact-row">
            {dayPicker}
            <MoneyField label="Taxa (opcional)" value={fee} onChange={setFee} />
          </div>
        ) : null}
        {enabled && teamNote ? <small className="home-compact-note">{teamNote}</small> : null}
        {footer}
      </SettingsCard>
    )

  return (
    <SettingsCard
      icon={<House size={20} />}
      title="Atendimento em domicílio"
      description={
        value.enabled
          ? `${services} ${services === 1 ? 'serviço marcado' : 'serviços marcados'} · ${value.feeCents ? `taxa de ${money(value.feeCents)}` : 'sem taxa de deslocamento'}`
          : 'Deixe a cliente agendar na casa dela.'
      }
    >
      <ToggleRow
        title="Atendo na casa da cliente"
        description="Depois, marque em cada serviço quais podem ser feitos em casa. Todo pedido em casa chega para você aprovar."
        isSelected={enabled}
        onChange={setEnabled}
        disabled={!value.canManage}
      />
      {enabled ? (
        <>
          {dayPicker}
          <MoneyField label="Taxa de deslocamento (opcional)" value={fee} onChange={setFee} />
        </>
      ) : null}
      {footer}
    </SettingsCard>
  )
}
