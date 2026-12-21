import type { DaySchedule, HolidayHours, Payload, ProfessionalSchedule } from './model'
import { defaultBreak } from './time-picker'

export function defaultWeekSchedule(): Payload['businessHours'] {
  return [1, 2, 3, 4, 5, 6, 0].map((weekday) => {
    const enabled = weekday > 0 && weekday < 6
    const start = '09:00'
    const end = weekday === 6 ? '13:00' : '18:00'
    return {
      weekday,
      enabled,
      start,
      end,
      breaks: enabled ? [defaultBreak(start, end)] : [],
    }
  })
}

export function cloneWeekSchedule(source: Payload['businessHours']): Payload['businessHours'] {
  return source.map((day) => ({
    ...day,
    breaks: (day.breaks ?? []).map((item) => ({ ...item })),
  }))
}

function sameBreaks(
  left: { start: string; end: string }[] | undefined,
  right: { start: string; end: string }[] | undefined,
) {
  const first = left ?? []
  const second = right ?? []
  if (first.length !== second.length) return false
  return first.every(
    (item, index) => item.start === second[index]?.start && item.end === second[index]?.end,
  )
}

function dayMatchesClinic(day: DaySchedule, clinic: DaySchedule) {
  return (
    !day.customBreak &&
    day.enabled === clinic.enabled &&
    day.start === clinic.start &&
    day.end === clinic.end &&
    sameBreaks(day.breaks, clinic.breaks)
  )
}

function holidayMatches(person: HolidayHours | undefined, clinic: HolidayHours | undefined) {
  if (!person || !clinic) return !person?.customBreak
  return (
    !person.customBreak &&
    person.enabled === clinic.enabled &&
    person.start === clinic.start &&
    person.end === clinic.end &&
    sameBreaks(person.breaks, clinic.breaks)
  )
}

function withDefaultInterval(day: DaySchedule): DaySchedule {
  if (!day.enabled || day.customBreak || (day.breaks ?? []).length > 0) return day
  return { ...day, breaks: [defaultBreak(day.start, day.end)] }
}

export function copyClinicDays(clinicDays: DaySchedule[], prior?: DaySchedule[]) {
  return cloneWeekSchedule(clinicDays).map((day) => {
    const previous = prior?.find((item) => item.weekday === day.weekday)
    const next = previous?.homeVisit == null ? day : { ...day, homeVisit: previous.homeVisit }
    return withDefaultInterval(next)
  })
}

function withDefaultHolidayInterval(holiday: HolidayHours | undefined) {
  if (!holiday?.enabled || holiday.customBreak || holiday.breaks.length > 0) return holiday
  return { ...holiday, breaks: [defaultBreak(holiday.start, holiday.end)] }
}

export function copyClinicHoliday(clinic: HolidayHours | undefined, prior?: HolidayHours) {
  if (!clinic) return prior
  return {
    enabled: clinic.enabled,
    start: clinic.start,
    end: clinic.end,
    breaks: clinic.breaks.map((item) => ({ ...item })),
    homeVisit: prior?.homeVisit,
  }
}

function decidedFollows(
  prior: ProfessionalSchedule | undefined,
  clinicDays: DaySchedule[],
  clinicHoliday: HolidayHours | undefined,
) {
  if (!prior) return true
  if (typeof prior.followsClinicHours === 'boolean') return prior.followsClinicHours
  const daysMatch = prior.days.every((day) => {
    const clinic = clinicDays.find((item) => item.weekday === day.weekday)
    return clinic ? dayMatchesClinic(day, clinic) : true
  })
  return daysMatch && holidayMatches(prior.holidayHours, clinicHoliday)
}

/**
 * A professional never works outside the space: a closed day turns off and the hours are cut to
 * the space's opening (the server refuses anything else). Breaks outside the day are dropped.
 */
export function clampToClinic(day: DaySchedule, clinic: DaySchedule | undefined): DaySchedule {
  if (!day.enabled) return day
  if (!clinic?.enabled) return { ...day, enabled: false, breaks: [] }
  const start = day.start < clinic.start ? clinic.start : day.start
  const end = day.end > clinic.end ? clinic.end : day.end
  if (start >= end) return { ...day, enabled: false, breaks: [] }
  const breaks = (day.breaks ?? [])
    .map((item) => ({
      ...item,
      start: item.start < start ? start : item.start,
      end: item.end > end ? end : item.end,
    }))
    .filter((item) => item.start < item.end && item.start > start && item.end < end)
  return { ...day, start, end, breaks }
}

/** Only one person attends and nobody goes to clients' homes: she and the space are one thing. */
export function isOneAttendant(payload: Payload) {
  // Home visits mark days per person, except with no studio: then every open day is a home day.
  return (
    payload.professionals.length === 1 &&
    (payload.clinic.homeService !== true || payload.clinic.noPhysicalAddress === true)
  )
}

/** Same days and opening hours as `source`, keeping `own` breaks that still fit. */
export function shareDays(source: DaySchedule[], own: DaySchedule[]): DaySchedule[] {
  return own.map((day) => {
    const base = source.find((item) => item.weekday === day.weekday)
    if (!base) return day
    return clampToClinic(
      {
        ...day,
        enabled: base.enabled,
        start: base.start,
        end: base.end,
        breaks: base.enabled ? day.breaks : [],
      },
      base,
    )
  })
}

export function syncProfessionalSchedules(payload: Payload): Payload {
  const roster = payload.professionals

  const existing = new Map(
    (payload.professionalSchedules ?? []).map((entry) => [entry.professionalId, entry]),
  )
  // One person and no home visits: a single schedule ("Espaço & Fulana"). Her own breaks from an
  // older draft move into the space once, then both are always the same copy, breaks included.
  if (isOneAttendant(payload) && roster[0]) {
    const person = roster[0]
    const prior = existing.get(person.id)
    const businessHours =
      prior && prior.followsClinicHours === false
        ? cloneWeekSchedule(payload.businessHours).map((day) => {
            const own = prior.days.find((item) => item.weekday === day.weekday)
            return day.enabled && own?.enabled
              ? clampToClinic(
                  { ...day, breaks: (own.breaks ?? []).map((item) => ({ ...item })) },
                  day,
                )
              : day
          })
        : cloneWeekSchedule(payload.businessHours)
    return {
      ...payload,
      businessHours,
      professionalSchedules: [
        {
          professionalId: person.id,
          name: person.name.trim(),
          followsClinicHours: true,
          days: cloneWeekSchedule(businessHours).map((day) =>
            prior?.days.find((item) => item.weekday === day.weekday)?.homeVisit == null
              ? day
              : {
                  ...day,
                  homeVisit: prior.days.find((item) => item.weekday === day.weekday)?.homeVisit,
                },
          ),
          holidayHours: payload.clinic.holidayHours
            ? copyClinicHoliday(payload.clinic.holidayHours, prior?.holidayHours)
            : undefined,
        },
      ],
    }
  }
  const clinicTemplate = cloneWeekSchedule(payload.businessHours)
  const clinicHoliday = payload.clinic.holidayHours
  const professionalSchedules: ProfessionalSchedule[] = roster.map((person) => {
    const prior = existing.get(person.id)
    const follows = decidedFollows(prior, clinicTemplate, clinicHoliday)
    return {
      professionalId: person.id,
      name: person.name.trim(),
      followsClinicHours: follows,
      days: (!prior || follows
        ? copyClinicDays(clinicTemplate, prior?.days)
        : isOneAttendant(payload)
          ? shareDays(clinicTemplate, cloneWeekSchedule(prior.days))
          : cloneWeekSchedule(prior.days).map((day) =>
              clampToClinic(
                day,
                clinicTemplate.find((item) => item.weekday === day.weekday),
              ),
            )
      ).map(withDefaultInterval),
      holidayHours: withDefaultHolidayInterval(
        follows
          ? clinicHoliday
            ? copyClinicHoliday(clinicHoliday, prior?.holidayHours)
            : undefined
          : prior?.holidayHours,
      ),
    }
  })
  return { ...payload, professionalSchedules }
}

export function validateDaySchedule(
  day: Payload['businessHours'][number],
  enabledLabel: string,
): string {
  const breaks = day.breaks ?? []
  if (!day.enabled) return ''
  if (day.start >= day.end) return `${enabledLabel}: o encerramento deve ser depois da abertura.`
  let cursor = day.start
  for (const item of [...breaks].sort((left, right) => left.start.localeCompare(right.start))) {
    if (item.start >= item.end)
      return `${enabledLabel}: o fim do intervalo deve ser depois do início.`
    if (item.start < cursor) return `${enabledLabel}: os intervalos não podem se sobrepor.`
    cursor = item.end
  }
  return ''
}

export function validateProfessionalDay(
  proDay: Payload['businessHours'][number],
  personName: string,
): string {
  return validateDaySchedule(proDay, personName)
}

export function validateClinicAndProfessionalHours(payload: Payload): string {
  for (const day of payload.businessHours) {
    const problem = validateDaySchedule(day, 'Clínica')
    if (problem) return problem
  }
  const synced = syncProfessionalSchedules(payload)
  for (const person of synced.professionalSchedules) {
    for (const day of person.days) {
      const problem = validateProfessionalDay(day, person.name)
      if (problem) return problem
    }
  }
  return ''
}

export function enforcePaymentPreferences(payload: Payload): Payload {
  if (payload.preferences.acceptInApp) return payload
  if (payload.preferences.packagePaymentMode === 'clinic_only') return payload
  return {
    ...payload,
    preferences: { ...payload.preferences, packagePaymentMode: 'clinic_only' },
  }
}
