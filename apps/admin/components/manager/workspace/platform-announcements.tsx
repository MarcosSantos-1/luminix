'use client'

import { Button } from '@heroui/react'
import { ArrowRight, Info, Lightbulb, Sparkles, Wrench, X, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { announcementLink } from '@/lib/announcement-link'
import type { ClinicApi } from '../settings/clinic-api'
import './workspace.css'

type Announcement = {
  id: string
  title: string
  body: string
  kind: string
  ctaLabel: string | null
  ctaUrl: string | null
}

/** Same names the Kommite panel uses when the announcement is written. */
const kinds: Record<string, { label: string; icon: LucideIcon }> = {
  info: { label: 'Informativo', icon: Info },
  novidade: { label: 'Novidade', icon: Sparkles },
  manutencao: { label: 'Manutenção', icon: Wrench },
  dica: { label: 'Dica', icon: Lightbulb },
}
const refreshEvery = 5 * 60_000
/** Longer messages start folded, so the day's agenda stays on the first screen. */
const foldAfter = 240

/** Kommite's announcements for this space, on top of the home screen until the person closes them. */
export function PlatformAnnouncements({ api }: { api: ClinicApi }) {
  const [items, setItems] = useState<Announcement[]>([])
  const [closed, setClosed] = useState<string[]>([])

  useEffect(() => {
    if (!api.ready) return
    let active = true
    let last = 0
    const load = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < refreshEvery) return
      last = Date.now()
      void api
        .get<{ announcements: Announcement[] }>('announcements')
        .then((data) => active && setItems(data.announcements))
        // The home works without them; the next round tries again.
        .catch(() => undefined)
    }
    load()
    // A panel left open still gets what was scheduled for later.
    const timer = window.setInterval(load, 60_000)
    document.addEventListener('visibilitychange', load)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [api])

  const close = (id: string) => {
    // Gone at once; if saving fails, it only comes back on the next visit.
    setClosed((current) => [...current, id])
    void api.post(`announcements/${id}/dismiss`, {}).catch(() => undefined)
  }
  const shown = items.filter((item) => !closed.includes(item.id))
  if (!shown.length) return null
  return (
    <section className="ws-announcements" aria-label="Avisos do Luminix">
      {shown.map((item) => (
        <AnnouncementCard key={item.id} item={item} onClose={() => close(item.id)} />
      ))}
    </section>
  )
}

function AnnouncementCard({ item, onClose }: { item: Announcement; onClose: () => void }) {
  const [open, setOpen] = useState(false)
  const kind = kinds[item.kind] ?? kinds.info
  const Icon = kind.icon
  const link = item.ctaLabel ? announcementLink(item.ctaUrl) : null
  const long = item.body.length > foldAfter
  const action = (
    <>
      {item.ctaLabel} <ArrowRight size={15} aria-hidden />
    </>
  )
  return (
    <article className={`ws-announcement is-${item.kind in kinds ? item.kind : 'info'}`}>
      <span className="ws-announcement-kind">
        <Icon size={14} aria-hidden /> {kind.label}
      </span>
      <h2>{item.title}</h2>
      <p className={long && !open ? 'is-folded' : undefined}>{item.body}</p>
      {long || link ? (
        <div className="ws-announcement-actions">
          {link ? (
            link.external ? (
              <a
                className="ws-announcement-cta"
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {action}
              </a>
            ) : (
              <Link className="ws-announcement-cta" href={link.href}>
                {action}
              </Link>
            )
          ) : null}
          {long ? (
            <button
              type="button"
              className="ws-announcement-more"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? 'Mostrar menos' : 'Ler tudo'}
            </button>
          ) : null}
        </div>
      ) : null}
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        className="ws-announcement-close"
        aria-label={`Dispensar o aviso: ${item.title}`}
        onPress={onClose}
      >
        <X size={16} />
      </Button>
    </article>
  )
}
