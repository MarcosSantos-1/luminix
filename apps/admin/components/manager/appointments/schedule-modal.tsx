'use client'

import { Button, Label, Spinner, Switch } from '@heroui/react'
import {
  CalendarDays,
  CalendarRange,
  Coffee,
  Copy,
  Palmtree,
  Plus,
  Store,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { TimeInputField } from '@/components/ui/fields'
import { professionalAvatar } from '@/components/onboarding/model'
import type { ClinicApi } from '../settings/clinic-api'
import { QuickModal } from '../quick-modal'
import type { BookingProfessional } from './booking-modal'
import { canceledNote, confirmFlag, useCancellationGuard } from './cancellation-guard'
import { ClosuresEditor } from './closures-editor'
import { WeekPlanner } from './week-planner'
import { SaveBar } from '@/components/manager/settings/settings-kit'
import { clampToClinic } from '@/components/onboarding/schedule-sync'
import { ToastNotice } from '@/components/ui/toast-notice'

export type Period = { start: string; end: string }
export type Day = {
  weekday: number
  enabled: boolean
  start: string
  end: string
  breaks: Period[]
}
export type WeeklyRow = { weekday: number; is_available: boolean; periods: Period[] }
export type OverrideRow = {
  local_date: string
  is_available: boolean
  periods: Period[]
  reason: string | null
  /** Set by the onboarding holiday answer (migration 0087) until the manager confirms. */
  holiday_default?: boolean
}
export type ProfessionalDayRow = WeeklyRow & { professional_id: string }
export type ProfessionalOverrideRow = OverrideRow & { professional_id: string }
export type TeamMember = {
  id: string
  name: string
  role: string
  gender: string
  audience: string
  membershipId: string | null
  photoAssetId: string
  photoUrl: string | null
  serviceIds: string[]
  serviceAudiences: Record<string, string>
  attends?: boolean
  homeVisits?: boolean
  days: Day[]
}

export const order = [1, 2, 3, 4, 5, 6, 0]
export const names = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

/** Open periods → "abre, fecha e intervalos", which is how people think about a day. */
export function fromPeriods(weekday: number, available: boolean, periods: Period[]): Day {
  const sorted = [...periods].sort((left, right) => left.start.localeCompare(right.start))
  if (!sorted.length)
    return { weekday, enabled: available, start: '09:00', end: '18:00', breaks: [] }
  return {
    weekday,
    enabled: available,
    start: sorted[0].start,
    end: sorted[sorted.length - 1].end,
    breaks: sorted
      .slice(1)
      .map((period, index) => ({ start: sorted[index].end, end: period.start })),
  }
}

export function toPeriods(day: Day): Period[] {
  if (!day.enabled) return []
  const breaks = [...day.breaks].sort((left, right) => left.start.localeCompare(right.start))
  const periods: Period[] = []
  let cursor = day.start
  for (const pause of breaks) {
    periods.push({ start: cursor, end: pause.start })
    cursor = pause.end
  }
  periods.push({ start: cursor, end: day.end })
  return periods
}

export function weekFrom(rows: WeeklyRow[]): Day[] {
  return order.map((weekday) => {
    const row = rows.find((item) => Number(item.weekday) === weekday)
    return fromPeriods(weekday, row?.is_available === true, row?.periods ?? [])
  })
}

export function problem(days: Day[]) {
  for (const day of days) {
    if (!day.enabled) continue
    const name = names[day.weekday]
    if (!(day.start < day.end)) return `${name}: o fechamento precisa ser depois da abertura.`
    const periods = toPeriods(day)
    if (periods.some((period) => !(period.start < period.end)))
      return `${name}: confira os intervalos — eles precisam caber dentro do horário e não se cruzar.`
  }
  return ''
}

/** First day a professional works outside the space (the server refuses it), in plain words. */
export function outsideClinic(days: Day[], clinic: Day[]) {
  for (const day of days) {
    if (!day.enabled) continue
    const open = clinic.find((item) => item.weekday === day.weekday)
    const name = names[day.weekday]
    if (!open?.enabled)
      return `${name}: o espaço está fechado nesse dia. Desligue o dia ou abra o espaço antes.`
    if (day.start < open.start)
      return `${name}: começa às ${day.start}, antes do espaço abrir (${open.start}).`
    if (day.end > open.end)
      return `${name}: vai até ${day.end}, depois do espaço fechar (${open.end}).`
  }
  return ''
}

/**
 * The only person who attends, with no home visits: the space and she are one thing. Days and
 * opening hours are shared; only her breaks are her own.
 */
export function soloAttendant(team: TeamMember[] | null) {
  const attending = (team ?? []).filter((item) => item.attends !== false)
  return attending.length === 1 && !attending[0].homeVisits ? attending[0] : null
}

/** Her week with the space's days and hours, keeping her breaks that still fit. */
export const personFromSpace = (space: Day[], own: Day[]) =>
  space.map((day) => {
    const mine = own.find((item) => item.weekday === day.weekday)
    return clampToClinic(
      { ...day, breaks: day.enabled ? (mine?.breaks ?? []).map((item) => ({ ...item })) : [] },
      day,
    ) as Day
  })

/** The space's week from hers: same days and hours, no breaks (those are hers). */
export const spaceFromPerson = (own: Day[]) => own.map((day) => ({ ...day, breaks: [] }))

export const fitToClinic = (days: Day[], clinic: Day[]) =>
  days.map(
    (day) =>
      clampToClinic(
        day,
        clinic.find((item) => item.weekday === day.weekday),
      ) as Day,
  )

export function summary(day: Day) {
  if (!day.enabled) return 'Fechado'
  const pause = day.breaks.length
    ? ` · intervalo ${day.breaks.map((item) => `${item.start}–${item.end}`).join(', ')}`
    : ''
  return `${day.start} às ${day.end}${pause}`
}

function WeekEditor({
  days,
  onChange,
  readOnly,
}: {
  days: Day[]
  onChange: (days: Day[]) => void
  readOnly?: boolean
}) {
  const patch = (weekday: number, change: Partial<Day>) =>
    onChange(days.map((day) => (day.weekday === weekday ? { ...day, ...change } : day)))
  const firstOpen = days.find((day) => day.enabled)
  return (
    <ul className="sch-week">
      {days.map((day) => {
        const name = names[day.weekday]
        return (
          <li key={day.weekday} className={day.enabled ? 'is-open' : undefined}>
            <div className="sch-day-head">
              <Switch
                isSelected={day.enabled}
                isDisabled={readOnly}
                onChange={(enabled) => patch(day.weekday, { enabled })}
                aria-label={`${name}: ${day.enabled ? 'aberto' : 'fechado'}`}
              >
                <Switch.Content>
                  <Label className="sr-only">{name}</Label>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                </Switch.Content>
              </Switch>
              <strong>{name}</strong>
              <span className="sch-day-state">{day.enabled ? 'Aberto' : 'Fechado'}</span>
            </div>
            {day.enabled && readOnly ? <p className="sch-day-summary">{summary(day)}</p> : null}
            {day.enabled && !readOnly ? (
              <div className="sch-day-body">
                <div className="sch-range">
                  <TimeInputField
                    ariaLabel={`${name}: abre às`}
                    value={day.start}
                    onChange={(start) => patch(day.weekday, { start })}
                  />
                  <span>até</span>
                  <TimeInputField
                    ariaLabel={`${name}: fecha às`}
                    value={day.end}
                    onChange={(end) => patch(day.weekday, { end })}
                  />
                </div>
                {day.breaks.map((pause, index) => (
                  <div className="sch-range is-break" key={index}>
                    <Coffee size={16} aria-hidden />
                    <TimeInputField
                      ariaLabel={`${name}: intervalo começa às`}
                      value={pause.start}
                      onChange={(start) =>
                        patch(day.weekday, {
                          breaks: day.breaks.map((item, position) =>
                            position === index ? { ...item, start } : item,
                          ),
                        })
                      }
                    />
                    <span>até</span>
                    <TimeInputField
                      ariaLabel={`${name}: intervalo termina às`}
                      value={pause.end}
                      onChange={(end) =>
                        patch(day.weekday, {
                          breaks: day.breaks.map((item, position) =>
                            position === index ? { ...item, end } : item,
                          ),
                        })
                      }
                    />
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      aria-label={`Remover intervalo de ${name}`}
                      onPress={() =>
                        patch(day.weekday, {
                          breaks: day.breaks.filter((_, position) => position !== index),
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                ))}
                <div className="sch-day-tools">
                  {day.breaks.length < 4 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() =>
                        patch(day.weekday, {
                          breaks: [...day.breaks, { start: '12:00', end: '13:00' }],
                        })
                      }
                    >
                      <Plus size={14} aria-hidden /> Intervalo
                    </Button>
                  ) : null}
                  {firstOpen?.weekday === day.weekday &&
                  days.filter((item) => item.enabled).length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() =>
                        onChange(
                          days.map((item) =>
                            item.enabled
                              ? {
                                  ...item,
                                  start: day.start,
                                  end: day.end,
                                  breaks: day.breaks.map((pause) => ({ ...pause })),
                                }
                              : item,
                          ),
                        )
                      }
                    >
                      <Copy size={14} aria-hidden /> Repetir nos outros dias abertos
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Rotina padrão: the space's week and each professional's week (what repeats every week).
 * Used in "Horários" and in Configurações → Rotina.
 */
export function StandardWeek({
  api,
  weekly,
  professionals,
  professionalAvailability,
  canManageHours,
  canManageTeam,
  onSaved,
  onCancel,
  footerSlot,
  onDirtyChange,
}: {
  api: ClinicApi
  weekly: WeeklyRow[]
  professionals: BookingProfessional[]
  professionalAvailability: ProfessionalDayRow[]
  canManageHours: boolean
  canManageTeam: boolean
  onSaved: (message: string) => void
  /** Shown as "Cancelar" next to save (inside the pop-up). */
  onCancel?: () => void
  /** Footer of the pop-up: the save button sits next to "Fechar". */
  footerSlot?: HTMLElement | null
  /** Unsaved changes, so "Fechar" can warn before discarding them. */
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [who, setWho] = useState('clinic')
  const [clinicDays, setClinicDays] = useState<Day[]>(() => weekFrom(weekly))
  const [team, setTeam] = useState<TeamMember[] | null>(null)
  const [personDays, setPersonDays] = useState<Record<string, Day[]>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const { guard, dialog } = useCancellationGuard()
  const [touched, setTouched] = useState(false)
  const [fixable, setFixable] = useState(false)
  const [staleTeam, setStaleTeam] = useState<TeamMember[]>([])
  useEffect(() => {
    onDirtyChange?.(touched)
  }, [touched, onDirtyChange])

  useEffect(() => {
    if (!canManageTeam || !professionals.length) return
    let active = true
    void api
      .get<{ professionals: TeamMember[] }>('team')
      .then((data) => active && setTeam(data.professionals))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [canManageTeam, professionals.length, api])

  const person = who === 'clinic' ? null : professionals.find((item) => item.id === who)
  const member = team?.find((item) => item.id === who) ?? null
  const savedPersonDays = (id: string): Day[] => {
    const own = team?.find((item) => item.id === id)
    if (own)
      return order.map(
        (weekday) =>
          own.days.find((day) => day.weekday === weekday) ?? fromPeriods(weekday, false, []),
      )
    return weekFrom(professionalAvailability.filter((row) => String(row.professional_id) === id))
  }
  const solo = soloAttendant(team)
  // One person: a single week "Espaço & Fulana". Starts from the space's days and hours with her
  // breaks, and saving writes the same week (breaks included) to both.
  const unifiedStart =
    solo && !touched ? personFromSpace(clinicDays, savedPersonDays(solo.id)) : null
  const days = solo
    ? (personDays[solo.id] ?? unifiedStart ?? clinicDays)
    : who === 'clinic'
      ? clinicDays
      : (personDays[who] ?? savedPersonDays(who))
  const readOnly = soloAttendant(team)
    ? !canManageHours || !canManageTeam
    : who === 'clinic'
      ? !canManageHours
      : !canManageTeam || !member

  async function run(work: (confirm: boolean) => Promise<unknown>, message: string) {
    setSaving(true)
    setError('')
    setDone('')
    try {
      const saved = await guard(work)
      // Went back from the list of affected clients: nothing was saved.
      if (saved === null) return
      setTouched(false)
      onSaved(message + canceledNote(saved))
      setDone(message + canceledNote(saved))
    } catch {
      setError('Não foi possível salvar os horários. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  function memberBody(item: TeamMember, nextDays: Day[]) {
    return {
      name: item.name,
      role: item.role,
      gender: item.gender,
      audience: item.audience,
      photoAssetId: item.photoAssetId,
      membershipId: item.membershipId,
      serviceIds: item.serviceIds,
      serviceAudiences: item.serviceAudiences,
      days: [...nextDays].sort((left, right) => left.weekday - right.weekday),
    }
  }

  /** After the space changes, who now works outside it (their saved routine). */
  function outsideAfter(clinic: Day[]) {
    return (team ?? []).filter((item) => outsideClinic(savedPersonDays(item.id), clinic))
  }

  function fitTeam() {
    const targets = staleTeam
    void run(async (confirm) => {
      let last: unknown
      for (const item of targets)
        last = await api.put(`team/${item.id}`, {
          ...confirmFlag(confirm),
          ...memberBody(item, fitToClinic(savedPersonDays(item.id), clinicDays)),
        })
      setStaleTeam([])
      setTeam(null)
      void api
        .get<{ professionals: TeamMember[] }>('team')
        .then((data) => setTeam(data.professionals))
        .catch(() => undefined)
      return last
    }, 'Rotina da equipe ajustada ao horário do espaço.')
  }

  const spaceBody = (week: Day[], confirm: boolean) => ({
    mode: 'weekly',
    days: week.map((day) => ({
      weekday: day.weekday,
      isAvailable: day.enabled,
      periods: toPeriods(day),
    })),
    ...confirmFlag(confirm),
  })

  function saveWeek() {
    const issue = problem(days)
    setFixable(false)
    if (issue) return setError(issue)
    // One person and the space are one thing: saving either saves both (only breaks are hers).
    if (solo) {
      const space = days
      const own = days
      return void run(
        async (confirm) => {
          const saved = await api.put('availability', spaceBody(space, confirm))
          if (saved === null) return null
          const person = await api.put(`team/${solo.id}`, {
            ...confirmFlag(confirm),
            ...memberBody(solo, own),
          })
          setClinicDays(space)
          setPersonDays((current) => ({ ...current, [solo.id]: own }))
          return person ?? saved
        },
        `Horário do espaço e de ${solo.name.split(' ')[0]} atualizados.`,
      )
    }
    if (who !== 'clinic') {
      const outside = outsideClinic(days, weekFrom(weekly))
      if (outside) {
        setFixable(true)
        return setError(outside)
      }
    }
    if (who === 'clinic')
      return void run(async (confirm) => {
        const saved = await api.put('availability', spaceBody(clinicDays, confirm))
        if (saved !== null) setStaleTeam(outsideAfter(clinicDays))
        return saved
      }, 'Rotina do espaço atualizada.')
    if (!member) return
    void run(
      (confirm) =>
        api.put(`team/${member.id}`, { ...confirmFlag(confirm), ...memberBody(member, days) }),
      `Rotina de ${member.name} atualizada.`,
    )
  }

  const saveBar = (
    <div className="sch-standard-foot">
      {onCancel ? (
        <Button variant="secondary" onPress={onCancel}>
          Cancelar
        </Button>
      ) : null}
      <Button isDisabled={saving} onPress={saveWeek}>
        {saving
          ? 'Salvando…'
          : solo
            ? `Salvar horário do espaço e de ${solo.name.split(' ')[0]}`
            : person
              ? `Salvar rotina de ${person.display_name.split(' ')[0]}`
              : 'Salvar rotina do espaço'}
      </Button>
    </div>
  )

  return (
    <div className="sch-standard">
      {dialog}
      {solo ? (
        <div className="sch-people" role="group" aria-label="De quem é a rotina">
          <button type="button" aria-pressed>
            <span className="sch-face">
              <Store size={16} aria-hidden />
            </span>
            Espaço & {solo.name.split(' ')[0]}
          </button>
        </div>
      ) : professionals.length ? (
        <div className="sch-people" role="group" aria-label="De quem é a rotina">
          <button type="button" aria-pressed={who === 'clinic'} onClick={() => setWho('clinic')}>
            <span className="sch-face">
              <Store size={16} aria-hidden />
            </span>
            Espaço
          </button>
          {professionals.map((item) => {
            const member = team?.find((entry) => entry.id === item.id)
            const photo = professionalAvatar(
              item.photo_url ?? member?.photoUrl,
              item.gender ?? member?.gender,
            )
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={who === item.id}
                onClick={() => {
                  setWho(item.id)
                  setError('')
                }}
              >
                <span className="sch-face">
                  {/* eslint-disable-next-line @next/next/no-img-element -- public team photo */}
                  <img src={photo} alt="" />
                </span>
                {item.display_name}
              </button>
            )
          })}
        </div>
      ) : null}
      {person && canManageTeam && !team ? (
        <div className="ws-loading" role="status">
          <Spinner size="sm" aria-hidden /> Carregando horários…
        </div>
      ) : (
        <WeekEditor
          days={days}
          readOnly={readOnly}
          onChange={(next) => {
            setDone('')
            setTouched(true)
            if (solo) setPersonDays((current) => ({ ...current, [solo.id]: next }))
            else if (who === 'clinic') setClinicDays(next)
            else setPersonDays((current) => ({ ...current, [who]: next }))
          }}
        />
      )}
      {person && readOnly && team !== null ? (
        <p className="sch-note">Só quem gerencia a equipe pode mudar estes horários.</p>
      ) : null}
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
      {solo ? (
        <p className="sch-note">
          Só {solo.name.split(' ')[0]} atende, então é um horário só: dias, horários e intervalos
          valem para o espaço e para ela.
        </p>
      ) : null}
      {fixable && who !== 'clinic' && !readOnly ? (
        <Button
          variant="secondary"
          onPress={() => {
            setPersonDays((current) => ({ ...current, [who]: fitToClinic(days, weekFrom(weekly)) }))
            setTouched(true)
            setFixable(false)
            setError('')
          }}
        >
          Ajustar ao horário do espaço
        </Button>
      ) : null}
      {staleTeam.length && canManageTeam ? (
        <div className="apt-error" role="status">
          <p>
            {staleTeam.map((item) => item.name.split(' ')[0]).join(', ')}{' '}
            {staleTeam.length > 1 ? 'trabalham' : 'trabalha'} fora do novo horário do espaço. Ajuste
            para os dias fechados ficarem de folga e o horário caber no do espaço.
          </p>
          <Button isDisabled={saving} onPress={fitTeam}>
            Ajustar rotina da equipe
          </Button>
        </div>
      ) : null}
      <ToastNotice message={done} onShown={() => setDone('')} />
      {readOnly ? null : footerSlot ? (
        createPortal(saveBar, footerSlot)
      ) : (
        // Settings page: the same floating bar as the other settings, shown once something changed.
        <SaveBar
          dirty={touched}
          state={
            saving
              ? { status: 'saving' }
              : error
                ? { status: 'error', message: error }
                : done
                  ? { status: 'saved', message: done }
                  : { status: 'idle' }
          }
          onSave={saveWeek}
          onDiscard={() => {
            setClinicDays(weekFrom(weekly))
            setPersonDays({})
            setTouched(false)
            setError('')
            setFixable(false)
          }}
          label={
            solo
              ? `Salvar horário do espaço e de ${solo.name.split(' ')[0]}`
              : person
                ? `Salvar rotina de ${person.display_name.split(' ')[0]}`
                : 'Salvar rotina do espaço'
          }
        />
      )}
    </div>
  )
}

type Tab = 'plan' | 'week' | 'closures'

/**
 * Horários: plan specific weeks (space and each professional, with copy/paste of a day), the
 * standard routine, and férias/fechamentos.
 */
export function ScheduleModal({
  api,
  isOpen,
  onOpenChange,
  weekly,
  professionals,
  professionalAvailability,
  canManageHours,
  canManageVacations,
  canManageTeam,
  initialTab,
  timezone,
  location,
  onSaved,
}: {
  api: ClinicApi
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  weekly: WeeklyRow[]
  professionals: BookingProfessional[]
  professionalAvailability: ProfessionalDayRow[]
  canManageHours: boolean
  canManageVacations: boolean
  canManageTeam: boolean
  /** Opens on this tab (e.g. "Férias e fechamentos" from a closed day). */
  initialTab?: Tab
  timezone: string
  location?: { city: string | null; state: string | null }
  onSaved: (message: string) => void
}) {
  const [tab, setTab] = useState<Tab>('plan')
  const [round, setRound] = useState(0)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [dirty, setDirty] = useState(false)
  const [askDiscard, setAskDiscard] = useState(false)
  const markDirty = useCallback((value: boolean) => {
    setDirty(value)
    if (!value) setAskDiscard(false)
  }, [])
  // Closing with unsaved hours asks first: "Fechar" alone used to drop them silently.
  const close = () => {
    if (dirty && !askDiscard) return setAskDiscard(true)
    setAskDiscard(false)
    setDirty(false)
    onOpenChange(false)
  }

  useEffect(() => {
    if (!isOpen) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts on the asked tab each time it opens
    setTab(initialTab ?? 'plan')
    setRound((value) => value + 1)
    setDirty(false)
    setAskDiscard(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, [isOpen])

  const tabs: { id: Tab; label: string; icon: typeof CalendarDays }[] = [
    { id: 'plan', label: 'Planejar semanas', icon: CalendarRange },
    { id: 'week', label: 'Rotina padrão', icon: CalendarDays },
    { id: 'closures', label: 'Férias e fechamentos', icon: Palmtree },
  ]

  return (
    <QuickModal
      isOpen={isOpen}
      onOpenChange={(open) => (open ? onOpenChange(true) : close())}
      size="xl"
      className="sch"
      title="Horários de atendimento"
      subtitle={
        professionals.length
          ? 'O espaço define quando as clientes podem agendar; cada profissional atende dentro disso.'
          : 'Quando as clientes podem agendar com você.'
      }
      footer={
        <>
          {askDiscard ? (
            <span className="sch-unsaved qm-foot-start" role="alert">
              Há alterações não salvas.
            </span>
          ) : null}
          <Button variant="secondary" onPress={close}>
            {askDiscard ? 'Descartar e fechar' : 'Fechar'}
          </Button>
          <div className="sch-foot-slot" ref={setSlot} />
        </>
      }
    >
      <div className="sch-tabs" role="tablist" aria-label="O que ajustar">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              if (id === tab) return
              if (dirty && !askDiscard) return setAskDiscard(true)
              setDirty(false)
              setAskDiscard(false)
              setTab(id)
            }}
          >
            <Icon size={17} aria-hidden /> {label}
          </button>
        ))}
      </div>

      {tab === 'plan' ? (
        <WeekPlanner
          key={round}
          api={api}
          weekly={weekly}
          professionals={professionals}
          professionalAvailability={professionalAvailability}
          canManageHours={canManageHours}
          timezone={timezone}
          location={location}
          onSaved={onSaved}
          footerSlot={slot}
          onDirtyChange={markDirty}
        />
      ) : tab === 'week' ? (
        <StandardWeek
          key={round}
          api={api}
          weekly={weekly}
          professionals={professionals}
          professionalAvailability={professionalAvailability}
          canManageHours={canManageHours}
          canManageTeam={canManageTeam}
          onSaved={onSaved}
          footerSlot={slot}
          onDirtyChange={markDirty}
        />
      ) : (
        <ClosuresEditor
          api={api}
          professionals={professionals}
          photos={{}}
          canManageSchedule={canManageHours}
          canManageVacations={canManageVacations}
          onSaved={onSaved}
        />
      )}
    </QuickModal>
  )
}
