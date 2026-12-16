'use client'

import { Button } from '@heroui/react'
import { ClipboardCheck } from 'lucide-react'
import { useState } from 'react'
import { durationChoices, evaluationItem, formatDuration } from '@/components/onboarding/model'
import { MoneyField, SelectField, TextAreaField, TextInputField } from '@/components/ui/fields'
import type { Catalog, Service } from '../business/catalog-model'
import { moneyInput, parseMoney } from '../business/format'
import { ClinicApiError, useClinicApi, useClinicResource, type ClinicApi } from './clinic-api'
import { LoadError, SettingsCard, SettingsSkeleton, ToggleRow } from './settings-kit'

/** Configurações → Avaliação: the first-visit evaluation, kept off the services list. */
export function EvaluationSettings({ clinicId }: { clinicId: string }) {
  const api = useClinicApi(clinicId)
  const catalog = useClinicResource<Catalog>(api, 'catalog')
  const data = catalog.data
  if (catalog.error && !data) return <LoadError message={catalog.error} onRetry={catalog.reload} />
  if (!data) return <SettingsSkeleton cards={1} />
  const evaluations = data.services.filter((service) => service.evaluation)
  return (
    <div className="settings-stack">
      {(evaluations.length ? evaluations : [undefined]).map((service) => (
        <EvaluationForm
          key={service ? `${service.id}-${service.status}` : 'new'}
          api={api}
          service={service}
          team={(data.team ?? []).map((person) => person.id)}
          canManage={data.canManage}
          onSaved={catalog.reload}
        />
      ))}
    </div>
  )
}

function EvaluationForm({
  api,
  service,
  team,
  canManage,
  onSaved,
}: {
  api: ClinicApi
  service?: Service
  team: string[]
  canManage: boolean
  onSaved: () => void
}) {
  const [id] = useState(() => service?.id ?? crypto.randomUUID())
  const [active, setActive] = useState(service?.status === 'active')
  const [name, setName] = useState(service?.name ?? evaluationItem.nome)
  const [description, setDescription] = useState(service?.description ?? evaluationItem.descricao)
  const [minutes, setMinutes] = useState(service?.durationMinutes ?? evaluationItem.duracao_minutos)
  const [price, setPrice] = useState(service?.priceCents ? moneyInput(service.priceCents) : '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function save() {
    const priceCents = price.trim() ? parseMoney(price) : 0
    if (!name.trim()) return setMessage({ ok: false, text: 'Escreva o nome.' })
    if (priceCents == null) return setMessage({ ok: false, text: 'Confira o valor.' })
    setBusy(true)
    setMessage(null)
    try {
      // A paused one can only be edited after coming back: its name may be in use.
      if (service && service.status === 'archived' && active)
        await api.post(`catalog/services/${id}/status`, { status: 'active' })
      const people = service ? (service.professionalIds ?? []) : team
      await api.put(`catalog/services/${id}`, {
        name: name.trim(),
        category: service?.category ?? evaluationItem.categoria,
        description: description.trim(),
        priceCents,
        priceType: 'fixed',
        durationMinutes: minutes,
        bookingMode: service?.bookingMode ?? 'instant',
        audience: service?.audience ?? 'all',
        sensitive: false,
        ...(people.length ? { professionalIds: people } : {}),
        ...(service ? {} : { evaluation: true }),
      })
      if (service?.status === 'active' && !active)
        await api.post(`catalog/services/${id}/status`, { status: 'archived' })
      setMessage({ ok: true, text: 'Avaliação salva.' })
      onSaved()
    } catch (error) {
      setMessage({
        ok: false,
        text:
          error instanceof ClinicApiError && error.status === 409
            ? 'Já existe um serviço com esse nome.'
            : 'Não foi possível salvar. Tente de novo.',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsCard
      icon={<ClipboardCheck size={20} />}
      title={service?.name ?? 'Avaliação'}
      description="Primeira visita para conhecer a cliente. Aparece no site como “Agendar avaliação”."
    >
      <ToggleRow
        title="Oferecer avaliação"
        description={active ? 'As clientes podem agendar.' : 'Não aparece para as clientes.'}
        isSelected={active}
        onChange={setActive}
        disabled={!canManage}
      />
      {active ? (
        <>
          <TextInputField label="Nome" value={name} maxLength={160} onChange={setName} />
          <TextAreaField
            label="O que acontece na avaliação"
            rows={3}
            maxLength={1200}
            value={description}
            onChange={setDescription}
          />
          <SelectField
            label="Duração"
            value={String(minutes)}
            options={[...new Set([...durationChoices, minutes])]
              .sort((a, b) => a - b)
              .map((value) => ({ id: String(value), label: formatDuration(value) }))}
            onChange={(value) => setMinutes(Number(value))}
          />
          <MoneyField
            label="Valor"
            description="Em branco: avaliação gratuita."
            value={price}
            onChange={setPrice}
          />
        </>
      ) : null}
      {message ? (
        <p className={message.ok ? 'settings-muted' : 'apt-error'} role="status">
          {message.text}
        </p>
      ) : null}
      {canManage && (service || active) ? (
        <Button isDisabled={busy} onPress={() => void save()}>
          {busy ? 'Salvando…' : 'Salvar avaliação'}
        </Button>
      ) : null}
    </SettingsCard>
  )
}
