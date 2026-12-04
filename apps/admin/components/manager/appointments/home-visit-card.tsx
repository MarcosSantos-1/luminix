'use client'

import { Button } from '@heroui/react'
import { CalendarClock, Check, ExternalLink, House, Navigation, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ClinicApi } from '../settings/clinic-api'
import type { AppointmentView } from './model'

type HomeInfo = {
  address: string
  point: { lat: number; lng: number } | null
  origin: { lat: number; lng: number } | null
  distanceMeters: number | null
}

function distanceLabel(meters: number) {
  return meters < 1000
    ? `${meters} m`
    : `${(meters / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`
}

/**
 * Home visit in the appointment sheet (0096/0098): the client's address on a Google map, how far
 * it is from the space and, while the request waits, Aprovar/Recusar.
 */
export function HomeVisitCard({
  api,
  item,
  pending,
  busy,
  onApprove,
  onDecline,
  onPropose,
}: {
  api: ClinicApi
  item: AppointmentView
  /** The client asked for it and the space has not answered yet. */
  pending: boolean
  busy: boolean
  onApprove?: () => void
  onDecline?: () => void
  /** Suggest another day/time (0099). */
  onPropose?: () => void
}) {
  const [info, setInfo] = useState<HomeInfo | null>(null)
  const [failed, setFailed] = useState(false)
  // Without access to client data the address is not sent, so there is nothing to look up.
  const canSee = Boolean(item.homeAddress)

  useEffect(() => {
    if (!canSee || !api.ready) return
    let active = true
    api
      .get<HomeInfo>(`appointments/${item.id}/home`)
      .then((body) => active && setInfo(body))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [api, canSee, item.id])

  const address = info?.address ?? item.homeAddress ?? ''
  const target = info?.point ? `${info.point.lat},${info.point.lng}` : address
  const mapSrc = target
    ? `https://maps.google.com/maps?q=${encodeURIComponent(target)}&z=15&hl=pt-BR&output=embed`
    : null
  const openUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target)}`
  const routeUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}${info?.origin ? `&origin=${info.origin.lat},${info.origin.lng}` : ''}`
  const fee = item.homeFeeCents
    ? `Deslocamento ${(item.homeFeeCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}${item.priceType === 'quote' && !item.priceAgreed ? ' (some ao valor final)' : ' (já no valor)'}`
    : null

  return (
    <section
      className={`sh-home${pending ? ' is-pending' : ''}`}
      aria-label="Atendimento em domicílio"
    >
      <header>
        <span className="sh-home-icon" aria-hidden>
          <House size={18} />
        </span>
        <div>
          <strong>
            {pending ? 'Pedido em domicílio · aguardando aprovação' : 'Atendimento em domicílio'}
          </strong>
          <span>{canSee ? address : 'Endereço visível para quem tem acesso às clientes.'}</span>
        </div>
      </header>
      {canSee ? (
        <>
          <p className="sh-home-facts">
            {info?.distanceMeters != null ? (
              <span>
                <Navigation size={14} aria-hidden /> A {distanceLabel(info.distanceMeters)} do
                espaço <small>(em linha reta)</small>
              </span>
            ) : info && !info.origin ? (
              <span>Cadastre o endereço do espaço para ver a distância.</span>
            ) : failed ? (
              <span>Não foi possível calcular a distância agora.</span>
            ) : !info ? (
              <span>Calculando a distância…</span>
            ) : null}
            {fee ? <span>{fee}</span> : null}
          </p>
          {mapSrc ? (
            <iframe
              className="sh-home-map"
              title={`Mapa: ${address}`}
              src={mapSrc}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          ) : null}
          <div className="sh-home-links">
            <a href={openUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={15} aria-hidden /> Abrir no Google Maps
            </a>
            <a href={routeUrl} target="_blank" rel="noreferrer">
              <Navigation size={15} aria-hidden /> Ver rota
            </a>
          </div>
        </>
      ) : null}
      {item.proposedStartsAt ? (
        <p className="sh-home-proposal">
          <CalendarClock size={14} aria-hidden /> Você sugeriu{' '}
          <strong>
            {new Date(item.proposedStartsAt).toLocaleString('pt-BR', {
              day: '2-digit',
              month: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'America/Sao_Paulo',
            })}
          </strong>
          . Aguardando a resposta da cliente.
        </p>
      ) : null}
      {pending && onApprove && onDecline ? (
        <div className="sh-home-decide">
          <p>Você (ou a profissional) atende neste endereço e horário?</p>
          <div>
            <Button size="sm" isDisabled={busy} onPress={onApprove}>
              <Check size={16} aria-hidden /> Aprovar
            </Button>
            {onPropose ? (
              <Button size="sm" variant="secondary" isDisabled={busy} onPress={onPropose}>
                <CalendarClock size={16} aria-hidden /> Sugerir outro horário
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" isDisabled={busy} onPress={onDecline}>
              <X size={16} aria-hidden /> Recusar
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
