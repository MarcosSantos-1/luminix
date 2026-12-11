'use client'

import {
  ArrowLeftRight,
  Bell,
  CalendarDays,
  History,
  House,
  LayoutGrid,
  Plus,
  UserRound,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { isClientTheme } from '@luminix/contracts/client-theme'
import { sanitize } from '../../c/previa/editor-preview'
import { HomeView } from '../../../components/client-app/home-view'
import { Avatar, SpaceLogo } from '../../../components/client-app/ui'
import { summarizeSpace } from '../../../lib/client-app/summary'
import type { Appointment } from '../../../lib/client-app/types'
import { editorOrigins } from '../../../lib/editor-origins'
import type { PublicClinic } from '../../../lib/public-clinic'

const sideLinks = [
  { label: 'Início', icon: House, current: true },
  { label: 'Serviços', icon: LayoutGrid },
  { label: 'Agenda', icon: CalendarDays },
  { label: 'Histórico', icon: History },
  { label: 'Notificações', icon: Bell },
  { label: 'Perfil', icon: UserRound },
]
const tabs = [
  { label: 'Início', icon: House, current: true },
  { label: 'Serviços', icon: LayoutGrid },
  { label: 'Agendar', icon: Plus, primary: true },
  { label: 'Agenda', icon: CalendarDays },
  { label: 'Perfil', icon: UserRound },
]

/** Only a valid palette id and up to ten service ids get through. */
function clientApp(value: unknown): PublicClinic['clientApp'] {
  if (!value || typeof value !== 'object') return null
  const { theme, services } = value as { theme?: unknown; services?: unknown }
  return {
    theme: isClientTheme(theme) ? theme : '',
    services: Array.isArray(services)
      ? services.filter((id): id is string => typeof id === 'string').slice(0, 10)
      : [],
  }
}

/** A sample visit tomorrow at 14:30, so the home shows the "next appointment" card. */
function sampleVisit(clinic: PublicClinic): Appointment[] {
  const service = clinic.services[0]
  if (!service) return []
  const day = new Date(Date.now() + 86_400_000)
  const start = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}T14:30`
  const now = new Date().toISOString()
  return [
    {
      id: 'previa',
      serviceId: service.id,
      serviceName: service.name,
      category: service.category,
      start,
      durationMinutes: service.durationMinutes,
      priceCents: service.priceCents,
      status: 'confirmed',
      createdAt: now,
      updatedAt: now,
      source: 'client',
      professionalId: null,
      professionalName: null,
      previousStart: null,
      rescheduledAt: null,
      paymentMethod: null,
      paid: false,
      presenceConfirmed: true,
      paidCents: 0,
    },
  ]
}

/**
 * Client area home as a client sees it, driven by the admin's client area editor
 * (postMessage from allowed origins only; links do not navigate).
 */
export function ClientAreaPreview() {
  const [clinic, setClinic] = useState<PublicClinic | null>(null)
  const [seed, setSeed] = useState(1)
  const [orphan, setOrphan] = useState(false)

  useEffect(() => {
    if (clinic) return
    const timer = window.setTimeout(() => setOrphan(true), window.parent !== window ? 8000 : 0)
    return () => window.clearTimeout(timer)
  }, [clinic])

  useEffect(() => {
    const allowed = editorOrigins()
    const host = window.parent !== window ? window.parent : null
    const onMessage = (event: MessageEvent) => {
      if (!host || !allowed.includes(event.origin) || event.source !== host) return
      const data = event.data as { type?: string; clinic?: unknown; seed?: unknown }
      if (data?.type !== 'luminix:client-preview') return
      const next = sanitize(data.clinic)
      if (!next) return
      window.clearInterval(announcing)
      setClinic({ ...next, clientApp: clientApp((data.clinic as PublicClinic).clientApp) })
      if (typeof data.seed === 'number' && Number.isFinite(data.seed)) setSeed(data.seed)
    }
    // Changes made straight on the preview go back to the editor, which owns the list.
    const post = (message: Record<string, unknown>) => {
      if (host)
        for (const origin of allowed)
          host.postMessage({ type: 'luminix:client-home', ...message }, origin)
    }
    const card = (target: EventTarget | null) =>
      (target as HTMLElement | null)?.closest?.<HTMLElement>('[data-home-id]') ?? null
    let dragged = ''
    const unmark = () =>
      document.querySelectorAll('.is-drop').forEach((item) => item.classList.remove('is-drop'))
    const onDragStart = (event: DragEvent) => {
      dragged = card(event.target)?.dataset.homeId ?? ''
    }
    const onDragOver = (event: DragEvent) => {
      const target = card(event.target)
      if (!dragged || !target) return
      event.preventDefault()
      unmark()
      if (target.dataset.homeId !== dragged) target.classList.add('is-drop')
    }
    const onDrop = (event: DragEvent) => {
      event.preventDefault()
      const over = card(event.target)?.dataset.homeId
      if (dragged && over && over !== dragged) post({ action: 'move', id: dragged, over })
    }
    const onDragEnd = () => {
      dragged = ''
      unmark()
    }
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      const action = target?.closest<HTMLElement>('[data-home-action]')?.dataset.homeAction
      if (action) post({ action, id: card(target)?.dataset.homeId })
      if (target?.closest('a, form, button')) event.preventDefault()
    }
    document.addEventListener('dragstart', onDragStart)
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('drop', onDrop)
    document.addEventListener('dragend', onDragEnd)
    const onSubmit = (event: Event) => event.preventDefault()
    window.addEventListener('message', onMessage)
    document.addEventListener('click', onClick, true)
    document.addEventListener('submit', onSubmit, true)
    const announce = () => {
      if (host)
        for (const origin of allowed)
          host.postMessage({ type: 'luminix:client-preview-ready' }, origin)
    }
    announce()
    let attempts = 0
    const announcing = window.setInterval(() => {
      if (++attempts >= 15) window.clearInterval(announcing)
      announce()
    }, 1000)
    return () => {
      window.clearInterval(announcing)
      window.removeEventListener('message', onMessage)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('dragstart', onDragStart)
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('drop', onDrop)
      document.removeEventListener('dragend', onDragEnd)
      document.removeEventListener('submit', onSubmit, true)
    }
  }, [])

  if (!clinic)
    return (
      <div className="ca ca-splash" data-theme="luminix" role="status">
        {orphan ? <p>Esta prévia abre a partir do editor da área do cliente.</p> : <span />}
      </div>
    )

  const summary = summarizeSpace(clinic)
  return (
    <div className="ca ca-app ca-preview" data-theme={summary.theme}>
      {/* Desktop (960px+): the same side menu as the signed-in area. */}
      <aside className="ca-side">
        <a className="ca-side-space" href="#">
          <SpaceLogo space={summary} size={42} />
          <span>
            <strong>{summary.name}</strong>
            <small>Trocar de espaço</small>
          </span>
          <ArrowLeftRight size={16} aria-hidden />
        </a>
        <nav aria-label="Navegação principal">
          <a href="#" className="ca-side-primary">
            <Plus size={19} aria-hidden /> Agendar
          </a>
          {sideLinks.map(({ label, icon: Icon, current }) => (
            <a key={label} href="#" aria-current={current ? 'page' : undefined}>
              <Icon size={19} aria-hidden /> {label}
            </a>
          ))}
        </nav>
        <a className="ca-side-user" href="#">
          <Avatar name="Ana Souza" size={38} />
          <span>
            <strong>Ana Souza</strong>
            <small>ana@exemplo.com</small>
          </span>
        </a>
      </aside>
      <main className="ca-main">
        <HomeView
          name="Ana Souza"
          summary={summary}
          appointments={sampleVisit(clinic)}
          unread={2}
          clinic={clinic}
          seed={seed}
          editing
        />
      </main>
      <nav className="ca-tabs" aria-label="Navegação principal">
        {tabs.map(({ label, icon: Icon, current, primary }) => (
          <a
            key={label}
            href="#"
            className={primary ? 'ca-tab-primary' : undefined}
            aria-current={current ? 'page' : undefined}
            aria-label={label}
          >
            <Icon size={primary ? 22 : 20} aria-hidden />
            {!primary && <span>{label}</span>}
          </a>
        ))}
      </nav>
    </div>
  )
}
