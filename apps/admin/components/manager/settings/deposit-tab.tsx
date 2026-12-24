'use client'

import { Banknote, CircleAlert, KeyRound, ListChecks, RotateCcw } from 'lucide-react'
import Image from 'next/image'
import { useState, type ReactNode } from 'react'
import { GiftCard } from '@/components/payments/gift-pix-card'
import {
  depositAmountCents,
  setServicesDeposit,
  withDepositEnabled,
} from '@/components/onboarding/deposit-policy'
import type { Payload, Service } from '@/components/onboarding/model'
import { depositEquipment, equipmentPresentation } from '@/components/onboarding/special-equipment'
import { MoneyField, SearchInput, SelectField, TextInputField } from '@/components/ui/fields'
import { formatPixKey, pixKeyLabels, pixKeyProblem, type PixKeyType } from '@/lib/pix-key'
import { money, moneyInput, parseMoney } from '../business/format'
import { useClinicApi, useClinicResource, type ClinicApi } from './clinic-api'
import { CancelRuleLines } from './cancel-rules'
import { toBody, toPayload, type RulesResponse } from './rules-settings'
import {
  LoadError,
  SaveBar,
  SettingsCard,
  SettingsSkeleton,
  ToggleRow,
  type SaveState,
} from './settings-kit'
import './deposit-tab.css'

type Pix = NonNullable<Payload['preferences']['pix']>
const noPix: Pix = { keyType: null, key: '', holderName: '', holdMinutes: 60 }
const percents = [10, 20, 25, 30, 50]

/** Configurações → Sinal: which services ask for a deposit and how much, without the steps. */
export function DepositTab({ clinicId, clinicName }: { clinicId: string; clinicName: string }) {
  const api = useClinicApi(clinicId)
  const resource = useClinicResource<RulesResponse>(api, 'booking-rules')
  const data = resource.data
  if (resource.error && !data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (!data) return <SettingsSkeleton cards={2} />
  if (!data.rules)
    return (
      <SettingsCard
        icon={<CircleAlert size={20} />}
        title="Conclua o cadastro para configurar o sinal"
        description="O sinal é criado na etapa Pagamentos do cadastro inicial."
      >
        <p className="settings-muted">Assim que o cadastro for concluído, você ajusta tudo aqui.</p>
      </SettingsCard>
    )
  const initial = toPayload(clinicName, data, data.rules)
  initial.preferences.pix = data.pix
    ? { ...data.pix, key: formatPixKey(data.pix.keyType, data.pix.key) }
    : noPix
  return (
    <Editor
      api={api}
      initial={initial}
      onSaved={resource.reload}
      gifts={<GiftCard api={api} data={data} />}
    />
  )
}

function Editor({
  api,
  initial,
  onSaved,
  gifts,
}: {
  api: ClinicApi
  initial: Payload
  onSaved: () => void
  gifts: ReactNode
}) {
  const [payload, setPayload] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [state, setState] = useState<SaveState>({ status: 'idle' })
  const [search, setSearch] = useState('')
  const preferences = payload.preferences
  const enabled = (preferences.depositScope ?? 'none') !== 'none'
  const percent = preferences.depositPercent ?? 30
  const pix = preferences.pix ?? noPix
  const dirty = JSON.stringify(payload) !== JSON.stringify(saved)
  const charged = payload.services.filter((service) => service.depositRequired)

  const change = (next: Payload) => {
    setPayload(next)
    if (state.status !== 'saving') setState({ status: 'idle' })
  }
  const prefs = (patch: Partial<Payload['preferences']>) =>
    change({ ...payload, preferences: { ...preferences, ...patch } })
  const update = (id: string, patch: Partial<Service>) =>
    change({
      ...payload,
      services: payload.services.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    })

  function problem() {
    if (!enabled) return null
    if (!charged.length) return 'Marque ao menos um serviço com sinal, ou desligue o sinal.'
    if (preferences.acceptInApp) return null
    if (!pix.keyType || !pix.key.trim()) return 'Informe a chave Pix que vai receber o sinal.'
    return pixKeyProblem(pix.keyType, pix.key)
  }

  async function save() {
    const issue = problem()
    if (issue) return setState({ status: 'error', message: issue })
    setState({ status: 'saving' })
    try {
      await api.put('booking-rules', toBody(payload, pix))
      setSaved(payload)
      // The deposit and the key decide the default of the gifts card below.
      onSaved()
      setState({ status: 'saved', message: 'Pronto! O sinal foi atualizado.' })
    } catch {
      setState({ status: 'error', message: 'Não foi possível salvar. Tente de novo.' })
    }
  }

  const needle = search.trim().toLocaleLowerCase('pt-BR')
  const byId = new Map(payload.services.map((service) => [service.id, service]))
  const special = payload.services.filter((service) => service.bookingMode === 'manual_release')
  const regular = payload.services.filter((service) => service.bookingMode !== 'manual_release')
  const groups = [
    ...depositEquipment(special).map((group) => ({
      name: group.name,
      image: equipmentPresentation(group.name).image,
      items: group.serviceIds.map((id) => byId.get(id)!),
    })),
    ...[...new Set(regular.map((service) => service.category))].map((category) => ({
      name: category,
      image: '',
      items: regular.filter((service) => service.category === category),
    })),
  ]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        `${item.name} ${group.name}`.toLocaleLowerCase('pt-BR').includes(needle),
      ),
    }))
    .filter((group) => group.items.length)

  return (
    <div className="settings-stack dep">
      <SettingsCard
        icon={<Banknote size={20} />}
        title="Sinal para reservar"
        description="Parte do preço paga antes para garantir o horário. É descontada do valor final."
      >
        <ToggleRow
          title="Cobrar sinal"
          description={
            enabled
              ? `${charged.length} ${charged.length === 1 ? 'serviço cobra' : 'serviços cobram'} sinal.`
              : 'Desligado: todas as reservas são gratuitas.'
          }
          isSelected={enabled}
          onChange={(on) => change(withDepositEnabled(payload, on))}
        />
        {enabled ? (
          <div className="dep-percent">
            <span>Quanto do preço, em geral</span>
            <div role="radiogroup" aria-label="Porcentagem do sinal">
              {[...new Set([...percents, percent])]
                .sort((a, b) => a - b)
                .map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={value === percent}
                    onClick={() => prefs({ depositPercent: value })}
                  >
                    {value}%
                  </button>
                ))}
            </div>
          </div>
        ) : null}
      </SettingsCard>

      <SettingsCard
        icon={<RotateCcw size={20} />}
        title="Cancelar e remarcar"
        description="Até quando a cliente muda o horário pelo app. Depois disso, vale a regra do sinal. É o mesmo ajuste de Regras e combinados."
      >
        <CancelRuleLines payload={payload} setPayload={change} />
      </SettingsCard>

      {enabled ? (
        <SettingsCard
          icon={<ListChecks size={20} />}
          title="Quais serviços cobram sinal"
          description="Ligue o serviço e veja quanto a cliente paga para reservar."
        >
          <SearchInput
            className="biz-search"
            ariaLabel="Buscar serviço"
            placeholder="Buscar serviço"
            value={search}
            onChange={setSearch}
          />
          {groups.map((group) => {
            const all = group.items.every((item) => item.depositRequired)
            return (
              <section key={`${group.image}-${group.name}`} className="dep-group">
                <header>
                  {group.image ? (
                    <Image src={group.image} alt="" width={80} height={80} sizes="40px" />
                  ) : null}
                  <h4>
                    {group.name}
                    {group.image ? <small>Aparelho ou material preparado</small> : null}
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      change(
                        setServicesDeposit(
                          payload,
                          group.items.map((item) => item.id),
                          !all,
                        ),
                      )
                    }
                  >
                    {all ? 'Tirar todos' : 'Marcar todos'}
                  </button>
                </header>
                <ul>
                  {group.items.map((service) => (
                    <Row
                      key={service.id}
                      service={service}
                      percent={percent}
                      onChange={(patch) => update(service.id, patch)}
                    />
                  ))}
                </ul>
              </section>
            )
          })}
          {!groups.length ? <p className="settings-muted">Nenhum serviço com esse nome.</p> : null}
        </SettingsCard>
      ) : null}

      {enabled && !preferences.acceptInApp ? (
        <SettingsCard
          icon={<KeyRound size={20} />}
          title="Pix que recebe o sinal"
          description="A cliente paga direto para você e o Luminix pede a sua confirmação."
        >
          <SelectField
            label="Tipo da chave"
            value={pix.keyType ?? ''}
            options={(Object.keys(pixKeyLabels) as PixKeyType[]).map((id) => ({
              id,
              label: pixKeyLabels[id],
            }))}
            onChange={(value) => {
              const keyType = value as PixKeyType
              prefs({ pix: { ...pix, keyType, key: formatPixKey(keyType, pix.key) } })
            }}
          />
          <TextInputField
            label="Chave Pix"
            value={pix.key}
            onChange={(key) => prefs({ pix: { ...pix, key: formatPixKey(pix.keyType, key) } })}
          />
          <TextInputField
            label="Nome que aparece no Pix"
            placeholder="Opcional: usa o nome do espaço"
            maxLength={60}
            value={pix.holderName}
            onChange={(holderName) => prefs({ pix: { ...pix, holderName } })}
          />
        </SettingsCard>
      ) : null}

      {gifts}

      <SaveBar
        dirty={dirty}
        state={state}
        onSave={() => void save()}
        onDiscard={() => {
          setPayload(saved)
          setState({ status: 'idle' })
        }}
        label="Salvar sinal"
      />
    </div>
  )
}

const modes = [
  { id: 'inherit', label: 'Porcentagem geral' },
  { id: 'percent', label: 'Outra porcentagem' },
  { id: 'fixed', label: 'Valor fixo' },
]

function Row({
  service,
  percent,
  onChange,
}: {
  service: Service
  percent: number
  onChange: (patch: Partial<Service>) => void
}) {
  const on = service.depositRequired === true
  const priced = service.priceType !== 'quote' && service.priceCents > 0
  const amount = depositAmountCents(service, percent)
  const mode = service.depositMode ?? 'inherit'
  const [custom, setCustom] = useState(false)
  return (
    <li className={on ? 'is-on' : undefined}>
      <div className="dep-row">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`Cobrar sinal de ${service.name}`}
          className="dep-switch"
          onClick={() => onChange({ depositRequired: !on })}
        />
        <div className="dep-name">
          <strong>{service.name}</strong>
          <small>
            {!priced
              ? 'Sem preço definido'
              : service.priceType === 'from'
                ? `A partir de ${money(service.priceCents)}`
                : `Preço ${money(service.priceCents)}`}
          </small>
        </div>
        <div className="dep-value">
          {on ? (
            <>
              <strong>{amount == null ? 'A definir' : money(amount)}</strong>
              <small>de sinal</small>
            </>
          ) : (
            <small>Sem sinal</small>
          )}
        </div>
      </div>
      {on && priced ? (
        custom || mode !== 'inherit' ? (
          <div className="dep-custom">
            <SelectField
              ariaLabel={`Sinal de ${service.name}`}
              value={mode}
              options={modes}
              onChange={(value) => {
                setCustom(value !== 'inherit')
                onChange({
                  depositMode: value as Service['depositMode'],
                  depositPercent: value === 'percent' ? percent : null,
                  depositCents: value === 'fixed' ? amount : null,
                })
              }}
            />
            {mode === 'percent' ? (
              <TextInputField
                ariaLabel="Porcentagem"
                inputMode="numeric"
                maxLength={3}
                suffix="%"
                value={String(service.depositPercent ?? '')}
                onChange={(value) =>
                  onChange({
                    depositPercent: Math.min(100, Number(value.replace(/\D/g, ''))) || null,
                  })
                }
              />
            ) : null}
            {mode === 'fixed' ? (
              <MoneyField
                ariaLabel="Valor do sinal"
                value={service.depositCents ? moneyInput(service.depositCents) : ''}
                onChange={(value) => onChange({ depositCents: parseMoney(value) || null })}
              />
            ) : null}
          </div>
        ) : (
          <button type="button" className="dep-change" onClick={() => setCustom(true)}>
            Mudar o valor deste
          </button>
        )
      ) : null}
    </li>
  )
}
