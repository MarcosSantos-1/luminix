'use client'

import { Button } from '@heroui/react'
import { CalendarDays, Check, Copy, Plus, Trash2, Wand } from 'lucide-react'
import { useState } from 'react'
import { ToastNotice } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import { MarketingArtAction } from './marketing-art-action'
import { readMarketingArt } from './marketing-art'
import type { AiKind, AiPrefill } from './marketing-ai'
import { MarketingEngine } from './marketing-engine'
import { addDays, blankPost, dayText, formatLabel, type Post } from './marketing-model'
import { PostEditor } from './marketing-post-editor'
import { PostFiles } from './marketing-studio'
import { Relationship } from './marketing-relationship'
import { Channels, Panel, Poster, display, photoFor } from './marketing-visuals'

export type Person = {
  id: string
  name: string
  phone: string | null
  email: string | null
  optIn: boolean
  /** May receive WhatsApp messages (marketing or WhatsApp consent). */
  whatsappOk?: boolean
}
export type AutoVoucher = {
  type: 'percent' | 'fixed' | 'service'
  value: number
  serviceId?: string | null
  days: number
  /** Goes in the voucher's own message. */
  note?: string
}
export type BirthdayAuto = {
  whatsapp: boolean
  email: boolean
  gift: string
  voucher: AutoVoucher | null
}
export type WinbackAuto = {
  whatsapp: boolean
  email: boolean
  days: number
  voucher: AutoVoucher | null
}
export type MarketingData = {
  today: string
  site: { slug: string; published: boolean }
  birthdayAuto: BirthdayAuto
  winbackAuto: WinbackAuto
  /** Messages that already left (this year's birthdays, last 90 days of "sentimos falta"). */
  sent: {
    clientId: string
    reason: 'birthday' | 'winback'
    channel: 'whatsapp' | 'email'
    sentAt: string
  }[]
  /** Automatic vouchers still within their validity. */
  vouchers: {
    clientId: string
    reason: 'birthday' | 'winback'
    expiresOn: string
    used: boolean
  }[]
  canIssueVouchers: boolean
  /** Which automatic WhatsApp messages can actually leave for this space. */
  whatsappAuto: { birthday: boolean; winback: boolean }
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
  onChanged,
}: {
  api: ClinicApi
  data: MarketingData
  clinicName: string
  color: string
  logoUrl?: string | null
  siteUrl: string
  canCreate: boolean
  onAi: (kind: AiKind, prefill?: AiPrefill) => void
  /** Opens the month of that day in the Calendário tab. */
  onOpenCalendar: (date: string) => void
  /** Reloads the page data after the automatic messages are saved. */
  onChanged: () => void
}) {
  const { today } = data
  const posts = useClinicResource<{ posts: Post[]; canManage: boolean }>(
    api,
    `marketing/posts?from=${today}&to=${addDays(today, 6)}`,
  )
  const [day, setDay] = useState(today)
  const [editing, setEditing] = useState<Post | null>(null)
  // Where banners waiting for approval are drawn: above everything else on the page.
  const [topSlot, setTopSlot] = useState<HTMLDivElement | null>(null)
  const [copiedId, setCopiedId] = useState<string>()
  // The post being deleted (asks first) and the result message.
  const [removing, setRemoving] = useState<Post | null>(null)
  const [removingBusy, setRemovingBusy] = useState(false)
  const [notice, setNotice] = useState('')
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

  async function removePost(post: Post) {
    setRemovingBusy(true)
    try {
      await api.post(`marketing/posts/${post.id}/remove`, {})
      setRemoving(null)
      setNotice(`"${post.title}" foi apagado.`)
      posts.reload()
    } catch {
      setNotice('Não foi possível apagar. Tente de novo.')
    } finally {
      setRemovingBusy(false)
    }
  }

  const copy = (id: string, text: string) =>
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id)
      setTimeout(() => setCopiedId(undefined), 2000)
    })

  return (
    <>
      <div ref={setTopSlot} />
      <div className="mk-grid is-single">
        <div className="mk-col">
          <Panel
            title="Sua semana"
            hint="O mesmo calendário, só os próximos 7 dias. Planeje, poste e marque como publicado."
            actions={
              <>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => setEditing(blankPost(today, { scheduledOn: day }))}
                  >
                    <Plus size={15} aria-hidden /> Planejar post
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" onPress={() => onOpenCalendar(day)}>
                  <CalendarDays size={15} aria-hidden /> Abrir no calendário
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
                        {post.notes?.trim() ? (
                          <small className="mk-muted">📝 {post.notes}</small>
                        ) : null}
                        <PostFiles post={post} />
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
                          {canManage ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Apagar ${post.title}`}
                              onPress={() => setRemoving(post)}
                            >
                              <Trash2 size={14} aria-hidden /> Apagar
                            </Button>
                          ) : null}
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
                <div className="mk-row">
                  {canManage ? (
                    <Button
                      size="sm"
                      onPress={() => setEditing(blankPost(today, { scheduledOn: day }))}
                    >
                      <Plus size={15} aria-hidden /> Planejar post
                    </Button>
                  ) : null}
                  {canCreate ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => onAi('art', { objective: 'booking', eventDate: day })}
                    >
                      <Wand size={15} aria-hidden /> Criar arte com IA
                    </Button>
                  ) : null}
                </div>
              </div>
            )}
          </Panel>
          <Relationship
            api={api}
            data={data}
            clinicName={clinicName}
            siteUrl={siteUrl}
            canManage={canCreate}
            onChanged={onChanged}
          />
        </div>
      </div>

      <MarketingEngine
        api={api}
        clinicName={clinicName}
        today={today}
        onCreate={onAi}
        topSlot={topSlot}
      />

      <ToastNotice message={notice} onShown={() => setNotice('')} />
      {removing ? (
        <QuickModal
          isOpen
          size="md"
          onOpenChange={(open) => !open && !removingBusy && setRemoving(null)}
          title="Apagar este post?"
          subtitle="Ele sai do seu calendário e não dá para desfazer."
          footer={
            <>
              <Button
                variant="secondary"
                isDisabled={removingBusy}
                onPress={() => setRemoving(null)}
              >
                Cancelar
              </Button>
              <Button
                variant="danger"
                isDisabled={removingBusy}
                onPress={() => void removePost(removing)}
              >
                <Trash2 size={15} aria-hidden /> {removingBusy ? 'Apagando…' : 'Apagar post'}
              </Button>
            </>
          }
        >
          <p className="mk-muted">
            {removing.title}
            {removing.scheduledOn
              ? ` · ${dayText(removing.scheduledOn, { weekday: 'long', day: 'numeric' })}`
              : ''}
          </p>
        </QuickModal>
      ) : null}

      {editing ? (
        <PostEditor
          key={editing.id}
          api={api}
          initial={editing}
          isNew={!list.some((post) => post.id === editing.id)}
          canManage={canManage}
          logoUrl={logoUrl}
          onCreateArt={
            canCreate
              ? () => {
                  setEditing(null)
                  onAi('art', { objective: 'booking', eventDate: day })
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
