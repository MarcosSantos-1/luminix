'use client'

import { Spinner } from '@heroui/react'
import { ChevronLeft, ChevronRight, Moon, Sun, Sunrise, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { dateBr } from '../business/format'
import type { ClinicApi } from '../settings/clinic-api'
import { buildSlots, type WindowData } from './booking-modal'
import type { AppointmentView } from './model'

type Month = { key: string; data: WindowData & { services: WindowData['services'] } }

const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const pad = (value: number) => String(value).padStart(2, '0')
const dayId = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`

/** Hours when every rented device of the visit is in the space (minutes of the day). */
function rentalWindows(services: WindowData['services'], ids: string[], date: string) {
  return services
    .filter((service) => ids.includes(service.id) && service.rental_dates)
    .reduce<[number, number][]>(
      (common, service) =>
        common.flatMap(([from, to]) =>
          (service.rental_hours?.[date] ?? []).flatMap(([start, end]) => {
            const left = Math.max(from, start)
            const right = Math.min(to, end)
            return left < right ? [[left, right] as [number, number]] : []
          }),
        ),
      [[0, 1440]],
    )
}

/**
 * New day and time of a visit: the month calendar of the client area, then only start times that
 * fit. For a rented device, times outside the hours it is in the space are never offered.
 */
export function ReschedulePicker({
  api,
  item,
  today,
  value,
  onChange,
}: {
  api: ClinicApi
  item: AppointmentView
  /** Clinic "today" as YYYY-MM-DD. */
  today: string
  value: { date: string; time: string }
  onChange: (next: { date: string; time: string }) => void
}) {
  const rentalDays = item.rentalDates?.filter((day) => day >= today) ?? null
  const [month, setMonth] = useState(() => (value.date || rentalDays?.[0] || today).slice(0, 7))
  const [loaded, setLoaded] = useState<Month | null>(null)
  const [failed, setFailed] = useState(false)
  const [comboServices, setComboServices] = useState<string[]>([])
  const [year, number] = month.split('-').map(Number)
  const length = new Date(year, number, 0).getDate()
  const lead = new Date(year, number - 1, 1, 12).getDay()

  useEffect(() => {
    let active = true
    void api
      .get<Month['data']>('agenda', {
        from: new Date(Date.UTC(year, number - 1, 0)).toISOString(),
        to: new Date(Date.UTC(year, number, 1, 23, 59)).toISOString(),
      })
      .then((data) => {
        if (!active) return
        setFailed(false)
        setLoaded({ key: month, data })
      })
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [api, month, year, number])

  const comboId = item.package?.kind === 'combo' ? item.package.id : null
  useEffect(() => {
    if (!comboId) return
    let active = true
    void api
      .get<{ packages: { id: string; items?: { serviceId: string }[] }[] }>(
        `clients/${item.clientId}/packages`,
      )
      .then((body) => {
        const found = body.packages.find((entry) => entry.id === comboId)
        if (active) setComboServices(found?.items?.map((line) => line.serviceId) ?? [])
      })
      // The server checks the hours again, so a missing list never books an invalid time.
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [api, comboId, item.clientId])

  const data = loaded?.key === month ? loaded.data : null
  const visit = data?.appointments.find((entry) => entry.id === item.id) as
    { service_id?: string; professional_id?: string | null } | undefined
  // The visit may be outside the month shown: then its service is found by name.
  const serviceId = visit?.service_id ?? data?.services.find((s) => s.name === item.service)?.id
  const serviceIds = [...(serviceId ? [serviceId] : []), ...comboServices]
  const duration = item.endsAt
    ? Math.round((Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60000)
    : Number(data?.services.find((s) => s.id === serviceId)?.duration_minutes ?? 60)

  const slotsOf = (date: string) => {
    if (!data) return []
    // Its own current time must not show as taken.
    const others = { ...data, appointments: data.appointments.filter((a) => a.id !== item.id) }
    return buildSlots(
      others,
      date,
      duration,
      visit?.professional_id ?? '',
      new Date(),
      rentalDays ? rentalWindows(data.services, serviceIds, date) : undefined,
    ).filter((slot) =>
      // A rented device: only what the client could book too (device there, space open, free).
      rentalDays ? slot.state === 'free' : slot.state !== 'past',
    )
  }

  const offered = (date: string) => {
    if (date < today) return false
    if (rentalDays) return rentalDays.includes(date) && (!data || slotsOf(date).length > 0)
    return data ? slotsOf(date).some((slot) => slot.state === 'free') : true
  }

  const slots = value.date && value.date.startsWith(month) ? slotsOf(value.date) : []
  const groups = [
    { label: 'Manhã', icon: Sunrise, items: slots.filter((s) => s.time < '12:00') },
    {
      label: 'Tarde',
      icon: Sun,
      items: slots.filter((s) => s.time >= '12:00' && s.time < '18:00'),
    },
    { label: 'Noite', icon: Moon, items: slots.filter((s) => s.time >= '18:00') },
  ].filter((group) => group.items.length)

  const move = (direction: 1 | -1) => {
    const next = new Date(year, number - 1 + direction, 1, 12)
    setMonth(`${next.getFullYear()}-${pad(next.getMonth() + 1)}`)
    onChange({ date: '', time: '' })
  }
  const lastMonth = (rentalDays?.at(-1) ?? '9999-12').slice(0, 7)

  return (
    <div className="rs">
      <div className="rs-calendar">
        <header>
          <button
            type="button"
            aria-label="Mês anterior"
            disabled={month <= today.slice(0, 7)}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={18} aria-hidden />
          </button>
          <strong>
            {new Date(year, number - 1, 1, 12).toLocaleDateString('pt-BR', {
              month: 'long',
              year: 'numeric',
            })}
          </strong>
          <button
            type="button"
            aria-label="Próximo mês"
            disabled={month >= lastMonth}
            onClick={() => move(1)}
          >
            <ChevronRight size={18} aria-hidden />
          </button>
        </header>
        <div className="rs-grid" role="group" aria-label="Dia">
          {weekdays.map((label) => (
            <span key={label}>{label}</span>
          ))}
          {Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, index) => {
            const day = index - lead + 1
            if (day < 1 || day > length) return <i key={`blank-${index}`} aria-hidden />
            const date = dayId(year, number, day)
            const free = offered(date)
            return (
              <button
                key={date}
                type="button"
                disabled={!free}
                aria-pressed={date === value.date}
                data-today={date === today || undefined}
                aria-label={`${dateBr(date)}${free ? '' : ', indisponível'}`}
                onClick={() => onChange({ date, time: '' })}
              >
                {day}
                {free ? <b aria-hidden /> : null}
              </button>
            )
          })}
        </div>
        <p className="rs-note">
          <b aria-hidden /> {rentalDays ? 'Dias com o aparelho no espaço' : 'Dias com atendimento'}
        </p>
      </div>

      {failed ? (
        <p className="apt-hint" role="alert">
          Não foi possível buscar os horários. Tente de novo.
        </p>
      ) : !data ? (
        <div className="ws-loading" role="status">
          <Spinner size="sm" aria-hidden /> Carregando horários…
        </div>
      ) : !value.date ? (
        <p className="apt-hint">Escolha um dia para ver os horários.</p>
      ) : !groups.length ? (
        <p className="apt-hint">Sem horários neste dia. Escolha outro.</p>
      ) : (
        groups.map(({ label, icon: Icon, items }) => (
          <section key={label} className="bk-slots" aria-label={label}>
            <h4>
              <Icon size={15} aria-hidden /> {label}
            </h4>
            <div>
              {items.map((slot) => (
                <button
                  key={slot.time}
                  type="button"
                  data-state={slot.state}
                  aria-pressed={slot.time === value.time}
                  aria-label={`${slot.time}${slot.state === 'outside' ? ', fora do expediente' : slot.state === 'busy' ? ', já ocupado' : ''}`}
                  onClick={() => onChange({ date: value.date, time: slot.time })}
                >
                  {slot.time}
                  {slot.state === 'busy' ? (
                    <UsersRound size={13} aria-hidden />
                  ) : slot.state === 'outside' ? (
                    <Moon size={13} aria-hidden />
                  ) : null}
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  )
}
