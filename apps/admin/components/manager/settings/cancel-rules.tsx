'use client'

import type { ReactNode } from 'react'
import { isSpecialService } from '@/components/onboarding/deposit-policy'
import { ruleChoices, type Payload } from '@/components/onboarding/model'
import './settings.css'

export const hoursLabel = (hours: number) =>
  hours === 0 ? 'Na hora' : hours < 24 || hours % 24 ? `${hours} h` : `${hours / 24} d`

/** One choice among a few values, as glass chips. The current value is kept even if unusual. */
export function Chips<T extends number | string | null>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const list = options.some((option) => option.value === value)
    ? options
    : [...options, { value, label: typeof value === 'number' ? String(value) : 'Atual' }]
  return (
    <div className="team-choice rules-chips" role="radiogroup" aria-label={label}>
      {list.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** A rule as a short sentence on the left and its value on the right. */
export function Line({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="rules-line">
      <div className="rules-line-copy">
        <strong>{title}</strong>
        {hint ? <small>{hint}</small> : null}
      </div>
      {children}
    </div>
  )
}

/**
 * Cancelar até / Remarcar até / Serviços especiais. The same lines appear in Regras e combinados,
 * in Sinal and in Recebimentos (Faltas e devoluções): all of them edit the same booking rules, so
 * what is changed in one shows in the others once saved.
 */
export function CancelRuleLines({
  payload,
  setPayload,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
}) {
  const p = payload.preferences
  const prefs = (patch: Partial<Payload['preferences']>) =>
    setPayload({ ...payload, preferences: { ...p, ...patch } })
  const hasSpecial = payload.services.some(isSpecialService)
  return (
    <>
      <Line title="Cancelar até">
        <Chips
          label="Cancelar até"
          value={p.cancellationHours}
          options={ruleChoices.cancel.map((value) => ({
            value,
            label: `${hoursLabel(value)} antes`,
          }))}
          onChange={(cancellationHours) => prefs({ cancellationHours })}
        />
      </Line>
      <Line title="Remarcar até" hint="Pode ser o mesmo prazo de cancelar.">
        <Chips<number | null>
          label="Remarcar até"
          value={p.reschedulingHours ?? null}
          options={[
            { value: null, label: 'Mesmo prazo' },
            ...ruleChoices.reschedule.map((value) => ({
              value,
              label: `${hoursLabel(value)} antes`,
            })),
          ]}
          onChange={(reschedulingHours) => prefs({ reschedulingHours })}
        />
      </Line>
      {hasSpecial ? (
        <Line
          title="Serviços especiais"
          hint="Com aparelho alugado ou material separado: prazo maior."
        >
          <Chips
            label="Prazo dos serviços especiais"
            value={p.specialCancellationHours}
            options={ruleChoices.specialCancel.map((value) => ({
              value,
              label: `${hoursLabel(value)} antes`,
            }))}
            onChange={(specialCancellationHours) => prefs({ specialCancellationHours })}
          />
        </Line>
      ) : null}
    </>
  )
}
