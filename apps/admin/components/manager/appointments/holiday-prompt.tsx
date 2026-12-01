'use client'

import { Button } from '@heroui/react'
import { CalendarHeart, Check, Clock3, DoorClosed, DoorOpen } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  holidayDefaultsBody,
  holidayScopeLabel,
  holidaysBetween,
  shiftDate,
  type Holiday,
} from '@/lib/holidays'
import type { ClinicApi } from '../settings/clinic-api'
import { canceledNote, confirmFlag, useCancellationGuard } from './cancellation-guard'
import type { OverrideRow, WeeklyRow } from './schedule-modal'

/** How far ahead the agenda asks (December 1st already reaches January 1st). */
const leadDays = 40
const snoozeDays = 3
/** Holiday defaults are synced once per page load and place (the API call is idempotent). */
const syncedDefaults = new Set<string>()

function periodsLabel(periods: { start: string; end: string }[]) {
  return periods.map((item) => `${item.start}–${item.end}`).join(' e ')
}

function snoozeKey(clinicId: string) {
  return `lx-holiday-snooze:${clinicId}`
}
function readSnoozes(clinicId: string): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(snoozeKey(clinicId)) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
function writeSnoozes(clinicId: string, value: Record<string, string>) {
  try {
    window.localStorage.setItem(snoozeKey(clinicId), JSON.stringify(value))
  } catch {
    // Private mode or blocked storage: the question simply comes back next time.
  }
}

/**
 * "Feriados chegando": upcoming holidays on days the space normally opens that still need the
 * manager. Two kinds:
 *  - default answer from the onboarding ("abre em feriados" → aberto no horário de feriados;
 *    "não abre" → fechado), saved as an unconfirmed special date: the card asks to confirm it
 *    or change it (closing a day with bookings goes through the cancellation dialog);
 *  - no answer at all (clinics without the onboarding answer): "vai abrir?".
 * "Perguntar depois" hides it for a few days on this device.
 */
export function HolidayPrompt({
  api,
  clinicId,
  today,
  location,
  weekly,
  onCustom,
  onSaved,
  onSynced,
  canManageHours = true,
  refresh = 0,
}: {
  api: ClinicApi
  clinicId: string
  today: string
  location?: { city: string | null; state: string | null }
  weekly: WeeklyRow[]
  onCustom: (date: string) => void
  onSaved: (message: string) => void
  /** The onboarding holiday answer was just applied to new dates: reload the agenda. */
  onSynced?: () => void
  /** Only schedule managers apply the defaults (the API checks it too). */
  canManageHours?: boolean
  /** Changes when the agenda reloads (an answer may have come from "Horários"). */
  refresh?: number
}) {
  const [answered, setAnswered] = useState<OverrideRow[] | null>(null)
  const [snoozed, setSnoozed] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { guard, dialog } = useCancellationGuard()

  const weekdayRule = (date: string) =>
    weekly.find((item) => Number(item.weekday) === new Date(`${date}T12:00:00Z`).getUTCDay())

  // Only holidays that fall on a day the space would open need a decision.
  const candidates = useMemo(
    () =>
      holidaysBetween(today, shiftDate(today, leadDays), {
        state: location?.state,
        city: location?.city,
      }).filter((item) => weekdayRule(item.date)?.is_available),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- weekly is read through weekdayRule
    [today, location?.state, location?.city, weekly],
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this device's snoozes once
    setSnoozed(readSnoozes(clinicId))
  }, [clinicId])

  // Rolls the onboarding answer forward (new year, new city) and follows a change of it.
  useEffect(() => {
    if (!api.ready || !canManageHours) return
    const key = `${clinicId}|${today}|${location?.state ?? ''}|${location?.city ?? ''}`
    if (syncedDefaults.has(key)) return
    syncedDefaults.add(key)
    void api
      .put<{ changed: number }>(
        'holiday-defaults',
        holidayDefaultsBody(today, { state: location?.state, city: location?.city }),
      )
      .then((body) => {
        if (!body.changed) return
        setReload((value) => value + 1)
        onSynced?.()
      })
      .catch(() => syncedDefaults.delete(key))
  }, [api, canManageHours, clinicId, today, location?.state, location?.city, onSynced])

  useEffect(() => {
    if (!api.ready || !candidates.length) return
    let active = true
    const first = candidates[0].date
    const last = candidates[candidates.length - 1].date
    void api
      .get<{ overrides: OverrideRow[] }>('agenda', {
        from: new Date(`${first}T00:00:00.000Z`).toISOString(),
        to: new Date(`${last}T23:59:59.999Z`).toISOString(),
      })
      .then((body) => active && setAnswered(body.overrides))
      .catch(() => active && setAnswered(null))
    return () => {
      active = false
    }
  }, [api, candidates, reload, refresh])

  const rowOf = (date: string) => answered?.find((row) => row.local_date.slice(0, 10) === date)
  const pending = answered
    ? candidates.filter((item) => {
        const row = rowOf(item.date)
        return (!row || row.holiday_default === true) && !((snoozed[item.date] ?? '') > today)
      })
    : []
  if (!pending.length) return dialog
  const allDefaults = pending.every((item) => rowOf(item.date)?.holiday_default)

  /** Keeps the default answer as it is; only the "padrão" mark goes away. */
  async function confirm(item: Holiday, row: OverrideRow) {
    setBusy(item.date)
    setError('')
    try {
      const saved = await guard((confirmCancel) =>
        api.put('availability', {
          mode: 'override',
          date: item.date,
          isAvailable: row.is_available,
          periods: row.is_available ? row.periods : [],
          reason: row.reason ?? (row.is_available ? `${item.name} (aberto)` : item.name),
          ...confirmFlag(confirmCancel),
        }),
      )
      if (saved === null) return
      setReload((value) => value + 1)
      onSaved(
        (row.is_available
          ? `${item.name}: confirmado, aberto das ${periodsLabel(row.periods)}.`
          : `${item.name}: confirmado, espaço fechado.`) + canceledNote(saved),
      )
    } catch {
      setError('Não foi possível salvar. Tente de novo.')
    } finally {
      setBusy('')
    }
  }

  async function decide(item: Holiday, open: boolean) {
    setBusy(item.date)
    setError('')
    try {
      const saved = await guard((confirm) =>
        api.put('availability', {
          mode: 'override',
          date: item.date,
          isAvailable: open,
          periods: open ? (weekdayRule(item.date)?.periods ?? []) : [],
          reason: open ? `${item.name} (aberto)` : item.name,
          ...confirmFlag(confirm),
        }),
      )
      if (saved === null) return
      setReload((value) => value + 1)
      onSaved(
        (open
          ? `${item.name}: aberto no horário de sempre.`
          : `${item.name}: espaço fechado, ninguém consegue agendar.`) + canceledNote(saved),
      )
    } catch {
      setError('Não foi possível salvar. Tente de novo.')
    } finally {
      setBusy('')
    }
  }

  function later(item: Holiday) {
    const until = [shiftDate(today, snoozeDays), shiftDate(item.date, -1)].sort()[0]
    const next = { ...snoozed, [item.date]: until > today ? until : shiftDate(today, 1) }
    setSnoozed(next)
    writeSnoozes(clinicId, next)
  }

  return (
    <>
      {dialog}
      <section className="hp" aria-label="Feriados chegando">
        <header>
          <span className="hp-icon">
            <CalendarHeart size={20} aria-hidden />
          </span>
          <div>
            <strong>
              {pending.length === 1 ? 'Feriado chegando' : `${pending.length} feriados chegando`} —{' '}
              {allDefaults ? 'confirme' : 'vai abrir?'}
            </strong>
            <p>
              {allDefaults
                ? 'Já deixamos como você respondeu no cadastro. Confirme ou mude cada dia: fechar um dia com clientes marcadas pede confirmação antes de cancelar.'
                : 'Responda agora para as clientes não agendarem num dia que você vai fechar.'}
            </p>
          </div>
        </header>
        <ul>
          {pending.map((item) => {
            const value = new Date(`${item.date}T12:00:00`)
            const row = rowOf(item.date)
            const preset = row?.holiday_default ? row : null
            return (
              <li
                key={item.date}
                data-default={preset ? (preset.is_available ? 'open' : 'closed') : undefined}
              >
                <time dateTime={item.date}>
                  <small>
                    {new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
                      .format(value)
                      .replace('.', '')}
                  </small>
                  <strong>{value.getDate()}</strong>
                  <small>
                    {new Intl.DateTimeFormat('pt-BR', { month: 'short' })
                      .format(value)
                      .replace('.', '')}
                  </small>
                </time>
                <div className="hp-name">
                  <strong>{item.name}</strong>
                  <small data-scope={item.scope}>{holidayScopeLabel[item.scope]}</small>
                  {preset ? (
                    <span className="hp-default">
                      {preset.is_available
                        ? `Aberto das ${periodsLabel(preset.periods)} · padrão`
                        : 'Fechado · padrão'}
                    </span>
                  ) : null}
                </div>
                <div className="hp-actions">
                  {preset ? (
                    <Button
                      className="hp-confirm"
                      size="sm"
                      variant="primary"
                      isDisabled={busy === item.date}
                      onPress={() => void confirm(item, preset)}
                    >
                      <Check size={15} aria-hidden />{' '}
                      {preset.is_available ? 'Confirmar aberto' : 'Confirmar fechado'}
                    </Button>
                  ) : null}
                  {preset && !preset.is_available ? null : (
                    <Button
                      className="hp-close"
                      size="sm"
                      variant="secondary"
                      isDisabled={busy === item.date}
                      onPress={() => void decide(item, false)}
                    >
                      <DoorClosed size={15} aria-hidden /> {preset ? 'Fechar neste dia' : 'Fechar'}
                    </Button>
                  )}
                  {preset?.is_available ? null : (
                    <Button
                      className="hp-open"
                      size="sm"
                      variant="secondary"
                      isDisabled={busy === item.date}
                      onPress={() => void decide(item, true)}
                    >
                      <DoorOpen size={15} aria-hidden />{' '}
                      {preset ? 'Abrir neste dia' : 'Abrir normal'}
                    </Button>
                  )}
                  <Button
                    className="hp-custom"
                    size="sm"
                    variant="secondary"
                    onPress={() => onCustom(item.date)}
                  >
                    <Clock3 size={15} aria-hidden /> Outro horário
                  </Button>
                  <Button
                    className="hp-later"
                    size="sm"
                    variant="secondary"
                    onPress={() => later(item)}
                  >
                    Perguntar depois
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
        {error ? (
          <p className="apt-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>
    </>
  )
}
