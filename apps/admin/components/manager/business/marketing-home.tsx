'use client'

import { Button } from '@heroui/react'
import {
  CalendarDays,
  Check,
  Columns2,
  Copy,
  ExternalLink,
  Megaphone,
  MessageCircle,
  PenLine,
  Pencil,
  Plus,
  Send,
  Wand,
  Image as ImageIcon,
} from 'lucide-react'
import { useState } from 'react'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import { dateBr, whatsapp } from './format'
import { MarketingArtAction } from './marketing-art-action'
import { readMarketingArt } from './marketing-art'
import type { AiKind } from './marketing-ai'
import {
  addDays,
  blankPost,
  capitalize,
  dayText,
  formatLabel,
  upcomingDates,
  type Post,
} from './marketing-model'
import type { MarketingPlanRequest } from './marketing-planner'
import { PostEditor } from './marketing-post-editor'
import { Channels, Chips, Panel, Poster, display, photoFor, photos } from './marketing-visuals'

export type Person = { id: string; name: string; phone: string | null }
export type MarketingData = {
  today: string
  site: { slug: string; published: boolean }
  birthdays: (Person & { day: number })[]
  inactive: (Person & { lastVisit: string | null })[]
}

const first = (name: string) => name.trim().split(/\s+/)[0]

export function MarketingHome({
  api,
  data,
  clinicName,
  brandName,
  color,
  services,
  logoUrl,
  siteUrl,
  canCreate,
  onPlan,
  onAi,
  onOpenCalendar,
  onEditSite,
}: {
  api: ClinicApi
  data: MarketingData
  clinicName: string
  brandName: string
  color: string
  services: string[]
  logoUrl?: string | null
  siteUrl: string
  canCreate: boolean
  onPlan: (request: MarketingPlanRequest) => void
  onAi: (kind: AiKind) => void
  onOpenCalendar: () => void
  onEditSite?: () => void
}) {
  const { today } = data
  const posts = useClinicResource<{ posts: Post[]; canManage: boolean }>(
    api,
    `marketing/posts?from=${today}&to=${addDays(today, 6)}`,
  )
  const [day, setDay] = useState(today)
  const [editing, setEditing] = useState<Post | null>(null)
  const [copiedId, setCopiedId] = useState<string>()
  const service = services[0] ?? 'um cuidado especial'
  const canManage = posts.data?.canManage === true
  const list = posts.data?.posts ?? []
  const week = Array.from({ length: 7 }, (_, index) => addDays(today, index))
  const here = list.filter((post) => post.scheduledOn === day)
  const dates = upcomingDates(today, clinicName, service).slice(0, 4)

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

  const tools = [
    {
      icon: <ImageIcon size={20} />,
      title: 'Arte para postar',
      text: 'Feed, story ou status',
      run: () => onAi('art'),
    },
    {
      icon: <PenLine size={20} />,
      title: 'Legenda e textos',
      text: 'Post, mensagem e hashtags',
      run: () => onAi('text'),
    },
    {
      icon: <Megaphone size={20} />,
      title: 'Campanha completa',
      text: 'Várias peças no calendário',
      run: () => onAi('campaign'),
    },
    {
      icon: <Columns2 size={20} />,
      title: 'Antes e depois',
      text: 'Com duas fotos suas',
      run: () => onPlan({ mode: 'photos', date: '' }),
    },
  ]

  return (
    <>
      {canCreate ? (
        <section className="mk-hero">
          <div className="mk-hero-copy">
            <span className="mk-badge">
              <Wand size={13} aria-hidden /> Criação com IA em prévia
            </span>
            <h2 className={display.className}>O que vamos divulgar hoje?</h2>
            <p>
              Artes, textos e campanhas com o nome e a cor de {brandName}. Escolha por onde começar.
            </p>
          </div>
          <div className="mk-hero-art" aria-hidden>
            <Poster
              ratio="story"
              shape="arch"
              color={color}
              photo={photos.skin}
              eyebrow={brandName}
              title="Sua pele pede pausa"
            />
            <Poster
              ratio="post"
              shape="split"
              color={color}
              photo={photos.salon}
              eyebrow="Agenda aberta"
              title="Cabelo novo nesta semana"
            />
            <Poster
              ratio="square"
              shape="blob"
              color={color}
              eyebrow={brandName}
              title="Terça é dia de se cuidar"
            />
          </div>
          <ul className="mk-tools">
            {tools.map((tool) => (
              <li key={tool.title}>
                <button type="button" onClick={tool.run}>
                  <span aria-hidden>{tool.icon}</span>
                  <strong>{tool.title}</strong>
                  <small>{tool.text}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mk-grid">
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
                  <Button size="sm" onPress={() => onPlan({ mode: 'single', date: day })}>
                    <Plus size={15} aria-hidden /> Criar para este dia
                  </Button>
                ) : null}
              </div>
            )}
          </Panel>

          <Relationship data={data} clinicName={clinicName} siteUrl={siteUrl} />
        </div>

        <div className="mk-col">
          <Panel title="Datas que vendem" hint="Poste alguns dias antes de cada uma.">
            {dates.length ? (
              <ul className="mk-dates">
                {dates.map((idea) => (
                  <li key={`${idea.date}-${idea.title}`}>
                    <span className="mk-dates-day">
                      <b className={display.className}>{Number(idea.date!.slice(8, 10))}</b>
                      <small>{dayText(idea.date!, { month: 'short' }).replace('.', '')}</small>
                    </span>
                    <span className="mk-dates-copy">
                      <strong>{idea.title}</strong>
                      <small>{capitalize(dayText(idea.date!, { weekday: 'long' }))}</small>
                    </span>
                    {canManage ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          const before = addDays(idea.date!, -3)
                          setEditing(
                            blankPost(today, {
                              title: idea.title,
                              caption: idea.caption,
                              scheduledOn: before < today ? today : before,
                            }),
                          )
                        }}
                      >
                        Preparar
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mk-muted">Nenhuma data especial nos próximos dois meses.</p>
            )}
          </Panel>

          <SiteShare
            url={siteUrl}
            clinicName={clinicName}
            published={data.site.published}
            onEdit={onEditSite}
          />
        </div>
      </div>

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

function Relationship({
  data,
  clinicName,
  siteUrl,
}: {
  data: MarketingData
  clinicName: string
  siteUrl: string
}) {
  const [group, setGroup] = useState<'birthdays' | 'inactive'>(
    data.birthdays.length || !data.inactive.length ? 'birthdays' : 'inactive',
  )
  const people =
    group === 'birthdays'
      ? data.birthdays.map((person) => ({
          ...person,
          meta: `Faz aniversário dia ${String(person.day).padStart(2, '0')}`,
          message: `Feliz aniversário, ${first(person.name)}! Todo o time do ${clinicName} deseja um dia lindo para você.`,
        }))
      : data.inactive.map((person) => ({
          ...person,
          meta: person.lastVisit
            ? `Última visita em ${dateBr(person.lastVisit)}`
            : 'Ainda não veio desde o cadastro',
          message: `Oi, ${first(person.name)}! Que saudade de você aqui no ${clinicName}. Que tal marcar um horário? ${siteUrl}`,
        }))
  return (
    <Panel
      title="Clientes para chamar hoje"
      hint="A mensagem já abre escrita no seu WhatsApp. O envio automático está em preparação."
    >
      <Chips
        label="Grupo de clientes"
        value={group}
        options={[
          { id: 'birthdays', label: `Aniversariantes do mês (${data.birthdays.length})` },
          { id: 'inactive', label: `Sumidas há 60 dias (${data.inactive.length})` },
        ]}
        onChange={setGroup}
      />
      {people.length ? (
        <ul className="mk-people">
          {people.map((person) => {
            const link = whatsapp(person.phone, person.message)
            return (
              <li key={person.id}>
                <span className="mk-avatar" aria-hidden>
                  {first(person.name).charAt(0)}
                </span>
                <span className="mk-people-copy">
                  <strong>{person.name}</strong>
                  <small>{person.meta}</small>
                </span>
                {link ? (
                  <a className="biz-whatsapp" href={link} target="_blank" rel="noopener noreferrer">
                    <MessageCircle size={15} aria-hidden /> Chamar
                  </a>
                ) : (
                  <small className="mk-muted">Sem WhatsApp</small>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mk-muted">
          {group === 'birthdays'
            ? 'Ninguém este mês. Só aparecem clientes com data de nascimento na ficha.'
            : 'Todas vieram nos últimos 60 dias. Que ótimo!'}
        </p>
      )}
    </Panel>
  )
}

function SiteShare({
  url,
  clinicName,
  published,
  onEdit,
}: {
  url: string
  clinicName: string
  published: boolean
  onEdit?: () => void
}) {
  const [copied, setCopied] = useState(false)
  const share = `Conheça o ${clinicName}! Veja nossos serviços e horários: ${url}`
  return (
    <Panel
      title="Seu site na bio"
      hint="Quem entra vê os serviços e agenda sozinha."
      actions={
        <span className="mk-state" data-on={published || undefined}>
          {published ? 'No ar' : 'Fora do ar'}
        </span>
      }
    >
      <button
        type="button"
        className="mk-link"
        onClick={() =>
          void navigator.clipboard?.writeText(url).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
          })
        }
      >
        <span>{url.replace(/^https?:\/\//, '')}</span>
        {copied ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}
        <em role="status">{copied ? 'Copiado' : 'Copiar'}</em>
      </button>
      <div className="mk-row">
        <a
          className="mk-action"
          href={`https://wa.me/?text=${encodeURIComponent(share)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Send size={15} aria-hidden /> WhatsApp
        </a>
        {published ? (
          <a className="mk-action" href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={15} aria-hidden /> Abrir
          </a>
        ) : null}
        {onEdit ? (
          <button type="button" className="mk-action" onClick={onEdit}>
            <Pencil size={15} aria-hidden /> Editar
          </button>
        ) : null}
      </div>
    </Panel>
  )
}
