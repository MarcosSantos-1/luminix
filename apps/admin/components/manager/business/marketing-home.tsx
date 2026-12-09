'use client'

import { Button } from '@heroui/react'
import { CalendarDays, Check, Copy, Plus } from 'lucide-react'
import { useState } from 'react'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import { MarketingArtAction } from './marketing-art-action'
import { readMarketingArt } from './marketing-art'
import type { AiKind, AiPrefill } from './marketing-ai'
import { MarketingEngine } from './marketing-engine'
import { addDays, blankPost, dayText, formatLabel, type Post } from './marketing-model'
import { PostEditor } from './marketing-post-editor'
import { Relationship } from './marketing-relationship'
import { Channels, Panel, Poster, display, photoFor } from './marketing-visuals'

export type Person = {
  id: string
  name: string
  phone: string | null
  email: string | null
  optIn: boolean
}
export type BirthdayAuto = { whatsapp: boolean; email: boolean; gift: string }
export type MarketingData = {
  today: string
  site: { slug: string; published: boolean }
  birthdayAuto: BirthdayAuto
  birthdays: (Person & { month: number; day: number })[]
  inactive: (Person & { lastVisit: string | null })[]
}

export function MarketingHome({
  api,
  data,
  clinicName,
  color,
  logoUrl,
  siteUrl,
  canCreate,
  onAi,
  onOpenCalendar,
}: {
  api: ClinicApi
  data: MarketingData
  clinicName: string
  color: string
  logoUrl?: string | null
  siteUrl: string
  canCreate: boolean
  onAi: (kind: AiKind, prefill?: AiPrefill) => void
  onOpenCalendar: () => void
}) {
  const { today } = data
  const posts = useClinicResource<{ posts: Post[]; canManage: boolean }>(
    api,
    `marketing/posts?from=${today}&to=${addDays(today, 6)}`,
  )
  const [day, setDay] = useState(today)
  const [editing, setEditing] = useState<Post | null>(null)
  const [copiedId, setCopiedId] = useState<string>()
  const canManage = posts.data?.canManage === true
  const list = posts.data?.posts ?? []
  const week = Array.from({ length: 7 }, (_, index) => addDays(today, index))
  const here = list.filter((post) => post.scheduledOn === day)

  async function markPublished(post: Post) {
    await api.put(`marketing/posts/${post.id}`, {
      title: post.title,
      caption: post.caption,
      scheduledOn: post.scheduledOn,
      scheduledTime: post.scheduledTime,
      channels: post.channels,
      format: post.format,
      status: 'published',
      mediaItemId: post.mediaItemId,
    })
    posts.reload()
  }

  const copy = (id: string, text: string) =>
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id)
      setTimeout(() => setCopiedId(undefined), 2000)
    })

  return (
    <>
      <div className="mk-grid is-single">
        <div className="mk-col">
          <Panel
            title="Sua semana"
            hint="Copie a legenda, poste e marque como publicado."
            actions={
              <>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => setEditing(blankPost(today, { scheduledOn: day }))}
                  >
                    <Plus size={15} aria-hidden /> Nova postagem
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" onPress={onOpenCalendar}>
                  <CalendarDays size={15} aria-hidden /> Ver o mês
                </Button>
              </>
            }
          >
            <div className="mk-week" role="radiogroup" aria-label="Dia da semana">
              {week.map((date, index) => {
                const count = list.filter((post) => post.scheduledOn === date).length
                return (
                  <button
                    key={date}
                    type="button"
                    role="radio"
                    aria-checked={day === date}
                    aria-label={`${dayText(date, { weekday: 'long', day: 'numeric' })}: ${count} postagens`}
                    onClick={() => setDay(date)}
                  >
                    <small>
                      {index === 0 ? 'Hoje' : dayText(date, { weekday: 'short' }).replace('.', '')}
                    </small>
                    <b className={display.className}>{Number(date.slice(8, 10))}</b>
                    <i data-count={Math.min(count, 3)} />
                  </button>
                )
              })}
            </div>

            {posts.error && !posts.data ? (
              <LoadError message={posts.error} onRetry={posts.reload} />
            ) : !posts.data ? (
              <SettingsSkeleton cards={1} />
            ) : here.length ? (
              <ul className="mk-posts">
                {here.map((post) => {
                  const art = post.variables ? readMarketingArt(post.variables) : null
                  return (
                    <li key={post.id} data-status={post.status}>
                      <button
                        type="button"
                        className="mk-posts-thumb"
                        aria-label={`Abrir ${post.title}`}
                        onClick={() => setEditing(post)}
                      >
                        <Poster
                          ratio="square"
                          shape={art ? 'blob' : 'arch'}
                          color={art?.color ?? color}
                          photo={post.mediaUrl ?? (art ? null : photoFor(post.title))}
                          title={post.title}
                        />
                      </button>
                      <div className="mk-posts-copy">
                        <strong>{post.title}</strong>
                        <span className="mk-posts-meta">
                          {post.scheduledTime ?? 'Sem horário'} · {formatLabel(post.format)}
                          <Channels ids={post.channels} />
                        </span>
                        {post.caption.trim() ? <p>{post.caption}</p> : null}
                        <div className="mk-row">
                          {post.status === 'published' ? (
                            <span className="mk-done">
                              <Check size={14} aria-hidden /> Publicado
                            </span>
                          ) : canManage ? (
                            <Button size="sm" onPress={() => void markPublished(post)}>
                              <Check size={14} aria-hidden /> Publiquei
                            </Button>
                          ) : null}
                          {post.caption.trim() ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onPress={() => copy(post.id, post.caption)}
                            >
                              {copiedId === post.id ? (
                                <Check size={14} aria-hidden />
                              ) : (
                                <Copy size={14} aria-hidden />
                              )}
                              {copiedId === post.id ? 'Copiada' : 'Copiar legenda'}
                            </Button>
                          ) : null}
                          <MarketingArtAction
                            title={post.title}
                            variables={post.variables}
                            url={post.mediaUrl}
                            logoUrl={logoUrl}
                          />
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="mk-empty">
                <strong>
                  Nada agendado para{' '}
                  {day === today ? 'hoje' : dayText(day, { weekday: 'long', day: 'numeric' })}.
                </strong>
                <small>Uma postagem simples já mantém o perfil vivo.</small>
                {canCreate ? (
                  <Button
                    size="sm"
                    onPress={() => onAi('art', { objective: 'booking', eventDate: day })}
                  >
                    <Plus size={15} aria-hidden /> Criar para este dia
                  </Button>
                ) : null}
              </div>
            )}
          </Panel>
          <Relationship
            api={api}
            data={data}
            clinicName={clinicName}
            siteUrl={siteUrl}
            canManage={canCreate}
          />
        </div>
      </div>

      <MarketingEngine api={api} clinicName={clinicName} today={today} onCreate={onAi} />

      {editing ? (
        <PostEditor
          key={editing.id}
          api={api}
          initial={editing}
          isNew={!list.some((post) => post.id === editing.id)}
          canManage={canManage}
          logoUrl={logoUrl}
          onClose={(changed) => {
            setEditing(null)
            if (changed) posts.reload()
          }}
        />
      ) : null}
    </>
  )
}
