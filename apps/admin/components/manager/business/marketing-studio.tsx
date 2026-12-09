'use client'

import { Button } from '@heroui/react'
import { CalendarDays, ChevronLeft, ChevronRight, Images, Play, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import {
  atNoon,
  blankPost,
  capitalize,
  dayText,
  formatLabel,
  iso,
  quickIdeas,
  type Post,
} from './marketing-model'
import type { MarketingPlanRequest } from './marketing-planner'
import { PostEditor } from './marketing-post-editor'
import { Panel } from './marketing-visuals'

const weekdays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

const monthLabel = (month: string) =>
  capitalize(
    new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(
      atNoon(`${month}-01`),
    ),
  )
const shiftMonth = (month: string, delta: number) => {
  const [year, value] = month.split('-').map(Number)
  return iso(new Date(year, value - 1 + delta, 1)).slice(0, 7)
}

/** How many photos and videos the post already has. */
export function PostFiles({ post }: { post: Post }) {
  const files = post.attachments ?? []
  if (!files.length) return null
  const videos = files.filter((file) => file.kind === 'video').length
  const photos = files.length - videos
  return (
    <span className="mk-files">
      {photos ? (
        <>
          <Images size={13} aria-hidden /> {photos} {photos === 1 ? 'imagem' : 'imagens'}
        </>
      ) : null}
      {videos ? (
        <>
          <Play size={13} aria-hidden /> {videos} {videos === 1 ? 'vídeo' : 'vídeos'}
        </>
      ) : null}
    </span>
  )
}

/**
 * Calendário de postagens: o mês (uma lista por dia no celular), as ideias guardadas sem data e
 * modelos de legenda que viram postagem em um toque.
 */
export function MarketingStudio({
  api,
  clinicName,
  services,
  today,
  initialDate,
  logoUrl,
  onPlan,
  onCreateArt,
  promotions = [],
  onOpenPromotion,
}: {
  api: ClinicApi
  clinicName: string
  services: string[]
  today: string
  initialDate?: string
  logoUrl?: string | null
  onPlan?: (request: MarketingPlanRequest) => void
  onCreateArt?: () => void
  /** Promotions with dates: shown on every day they are on. */
  promotions?: { id: string; name: string; startsOn: string; endsOn: string | null }[]
  onOpenPromotion?: (id: string) => void
}) {
  const [month, setMonth] = useState(() => (initialDate || today).slice(0, 7))
  const range = useMemo(() => {
    const [year, value] = month.split('-').map(Number)
    return { from: `${month}-01`, to: iso(new Date(year, value, 0)) }
  }, [month])
  const posts = useClinicResource<{ posts: Post[]; canManage: boolean }>(
    api,
    `marketing/posts?from=${range.from}&to=${range.to}`,
  )
  const [editing, setEditing] = useState<Post | null>(null)
  const days = useMemo(() => {
    const [year, value] = month.split('-').map(Number)
    const first = new Date(year, value - 1, 1)
    const lead = (first.getDay() + 6) % 7
    const length = new Date(year, value, 0).getDate()
    return Array.from(
      { length: Math.ceil((lead + length) / 7) * 7 },
      (_, index) => new Date(year, value - 1, 1 - lead + index),
    )
  }, [month])

  if (posts.error && !posts.data) return <LoadError message={posts.error} onRetry={posts.reload} />
  if (!posts.data) return <SettingsSkeleton cards={1} />

  const canManage = posts.data.canManage === true
  const list = posts.data.posts
  const dated = list.filter((post) => post.scheduledOn)
  const ideas = list.filter((post) => !post.scheduledOn)
  const planned = dated.filter((post) => post.status !== 'published').length
  const published = dated.length - planned
  const start = month > today.slice(0, 7) ? `${month}-01` : today
  // "+" on a day: a post on that day (the art comes from Suas artes or is created with IA).
  const add = (date: string) => setEditing(blankPost(date))
  const promosOn = (date: string) =>
    promotions.filter((item) => item.startsOn <= date && (!item.endsOn || item.endsOn >= date))
  const service = services[0] ?? 'um cuidado especial'
  const monthPromos = promotions.filter(
    (item) => item.startsOn <= range.to && (!item.endsOn || item.endsOn >= range.from),
  )

  return (
    <>
      <Panel
        title={
          <span className="mk-month">
            <button
              type="button"
              aria-label="Mês anterior"
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft size={18} aria-hidden />
            </button>
            <span>{monthLabel(month)}</span>
            <button
              type="button"
              aria-label="Próximo mês"
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight size={18} aria-hidden />
            </button>
          </span>
        }
        hint={
          <span className="mk-legend">
            <span data-status="planned">{planned} agendadas</span>
            <span data-status="published">{published} publicadas</span>
          </span>
        }
        actions={
          canManage ? (
            <>
              <Button size="sm" variant="secondary" onPress={() => setEditing(blankPost(start))}>
                <Plus size={15} aria-hidden /> Planejar post
              </Button>
              {onPlan ? (
                <Button size="sm" onPress={() => onPlan({ mode: 'week', date: start })}>
                  <CalendarDays size={15} aria-hidden /> Planejar campanha
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        <div className="mk-cal" role="grid" aria-label={`Postagens de ${monthLabel(month)}`}>
          {weekdays.map((label) => (
            <span key={label} className="mk-cal-weekday" aria-hidden>
              {label}
            </span>
          ))}
          {days.map((day) => {
            const date = iso(day)
            const here = dated.filter((post) => post.scheduledOn === date)
            const outside = date.slice(0, 7) !== month
            return (
              <div
                key={date}
                role="gridcell"
                className="mk-day"
                data-outside={outside || undefined}
                data-today={date === today || undefined}
                data-past={date < today || undefined}
                data-selected={date === initialDate || undefined}
              >
                <span className="mk-day-head">
                  <span>{day.getDate()}</span>
                  {canManage && !outside && date >= today ? (
                    <button
                      type="button"
                      className="mk-day-add"
                      aria-label={`Criar para ${day.toLocaleDateString('pt-BR')}`}
                      onClick={() => add(date)}
                    >
                      <Plus size={13} aria-hidden />
                    </button>
                  ) : null}
                </span>
                {here.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    className="mk-event"
                    data-status={post.status}
                    title={post.title}
                    onClick={() => setEditing(post)}
                  >
                    {post.mediaUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={post.mediaUrl} alt="" loading="lazy" />
                    ) : null}
                    <small>
                      {post.scheduledTime ? `${post.scheduledTime} · ` : ''}
                      {formatLabel(post.format)}
                    </small>
                    <span>{post.title}</span>
                    <PostFiles post={post} />
                  </button>
                ))}
                {promosOn(date).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="mk-promo"
                    title={`Promoção: ${item.name}`}
                    data-edge={item.startsOn === date || day.getDay() === 1 ? 'start' : 'middle'}
                    onClick={() => onOpenPromotion?.(item.id)}
                  >
                    🏷️ {item.startsOn === date || day.getDay() === 1 ? item.name : ''}
                  </button>
                ))}
              </div>
            )
          })}
        </div>
        {monthPromos.length ? (
          <div className="mk-month-promos" aria-label="Promoções do mês">
            {monthPromos.map((item) => (
              <button key={item.id} type="button" onClick={() => onOpenPromotion?.(item.id)}>
                🏷️ <strong>{item.name}</strong>
                <small>
                  {dayText(item.startsOn, { day: '2-digit', month: 'short' })}
                  {item.endsOn
                    ? ` a ${dayText(item.endsOn, { day: '2-digit', month: 'short' })}`
                    : ' em diante'}
                </small>
              </button>
            ))}
          </div>
        ) : null}
        {/* Celular: o mês vira uma lista por dia (a grade fica pequena demais). */}
        <ol className="mk-agenda" aria-label={`Postagens de ${monthLabel(month)}`}>
          {[...new Set(dated.map((post) => post.scheduledOn as string))].sort().map((date) => (
            <li key={date} data-today={date === today || undefined}>
              <span className="mk-agenda-date">
                <b>{Number(date.slice(8, 10))}</b>
                <small>{dayText(date, { weekday: 'short' })}</small>
              </span>
              <span className="mk-agenda-posts">
                {dated
                  .filter((post) => post.scheduledOn === date)
                  .map((post) => (
                    <button
                      key={post.id}
                      type="button"
                      className="mk-event"
                      data-status={post.status}
                      onClick={() => setEditing(post)}
                    >
                      <small>
                        {post.scheduledTime ? `${post.scheduledTime} · ` : ''}
                        {formatLabel(post.format)}
                      </small>
                      {post.mediaUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={post.mediaUrl} alt="" loading="lazy" />
                      ) : null}
                      <span>{post.title}</span>
                      <PostFiles post={post} />
                    </button>
                  ))}
              </span>
            </li>
          ))}
          {dated.length === 0 ? (
            <li className="mk-agenda-empty">Nenhuma postagem neste mês ainda.</li>
          ) : null}
        </ol>
      </Panel>

      <Panel
        title="Ideias para quando faltar assunto"
        hint="Toque em uma ideia: a legenda já vem escrita, você ajusta e escolhe a data."
      >
        {ideas.length ? (
          <>
            <span className="mk-label">Guardadas por você</span>
            <div className="mk-chips">
              {ideas.map((post) => (
                <button key={post.id} type="button" onClick={() => setEditing(post)}>
                  {post.title}
                </button>
              ))}
            </div>
          </>
        ) : null}
        <ul className="mk-ideas">
          {quickIdeas(clinicName, service).map((idea) => (
            <li key={idea.title}>
              <button
                type="button"
                disabled={!canManage}
                onClick={() =>
                  setEditing(
                    blankPost(today, {
                      title: idea.title,
                      caption: idea.caption,
                      status: 'idea',
                      scheduledOn: null,
                    }),
                  )
                }
              >
                <strong>{idea.title}</strong>
                <small>{idea.caption}</small>
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      {editing ? (
        <PostEditor
          key={editing.id}
          api={api}
          initial={editing}
          isNew={!list.some((post) => post.id === editing.id)}
          canManage={canManage}
          logoUrl={logoUrl}
          onCreateArt={
            onCreateArt
              ? () => {
                  setEditing(null)
                  onCreateArt()
                }
              : undefined
          }
          onClose={(changed) => {
            setEditing(null)
            if (changed) posts.reload()
          }}
        />
      ) : null}
    </>
  )
}
