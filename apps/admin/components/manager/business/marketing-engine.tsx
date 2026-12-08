'use client'

import { Button } from '@heroui/react'
import {
  BadgePercent,
  CalendarHeart,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Download,
  Image as ImageIcon,
  Images,
  Layers,
  Lightbulb,
  Loader2,
  MessageCircle,
  Pencil,
  RectangleHorizontal,
  RectangleVertical,
  RefreshCw,
  Smartphone,
  Square,
  ThumbsDown,
  ThumbsUp,
  TriangleAlert,
  Type,
  Wand,
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AnalyzingImage } from '@/components/ui/analyzing-image'
import { SearchInput, SelectField, TextAreaField, TextInputField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { InstagramGlyph, InstagramPublishModal } from './instagram'
import { ClientPicker, type ClientChoice } from '../clients/client-picker'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import { useWorkspaceSignals } from '../workspace/workspace-signals'
import type { AiKind, AiPrefill } from './marketing-ai'
import {
  apiMessage,
  errorText,
  formatOf,
  formatOptions,
  pending,
  statusText,
  type AiInfo,
  type Campaign,
  type FormatId,
  type Piece,
} from './marketing-engine-model'
import { dayText, upcomingDates } from './marketing-model'
import { Chips, display } from './marketing-visuals'
import './marketing-engine.css'

type Open = (kind: AiKind, prefill?: AiPrefill) => void

const formatIcon: Record<FormatId, typeof Square> = {
  portrait: RectangleVertical,
  square: Square,
  story: Smartphone,
  banner: RectangleHorizontal,
}

const shortFormat: Record<FormatId, string> = {
  portrait: 'Feed',
  square: 'Quadrado',
  story: 'Story',
  banner: 'Banner',
}

type Filter = 'all' | 'ready' | 'approved' | 'app' | 'working' | 'attention'
const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'ready', label: 'Prontas' },
  { id: 'approved', label: 'Aprovadas' },
  { id: 'app', label: 'No app' },
  { id: 'working', label: 'Gerando' },
  { id: 'attention', label: 'Revisar' },
]

/** One line about the campaign, for the badge on its card. */
function stateOf(campaign: Campaign): { id: Filter; label: string; icon: ReactNode } {
  const pieces = campaign.pieces
  if (pieces.some((p) => pending(p.status)))
    return {
      id: 'working',
      label: 'Gerando',
      icon: <Loader2 size={13} className="mkg-spin" aria-hidden />,
    }
  if (pieces.some((p) => p.appBanner === 'approved'))
    return { id: 'app', label: 'No app', icon: <Smartphone size={13} aria-hidden /> }
  if (pieces.some((p) => p.approval === 'approved'))
    return { id: 'approved', label: 'Aprovada', icon: <Check size={13} aria-hidden /> }
  if (pieces.every((p) => p.status === 'failed'))
    return {
      id: 'attention',
      label: 'Não deu certo',
      icon: <TriangleAlert size={13} aria-hidden />,
    }
  if (pieces.some((p) => p.status === 'attention' || (p.appBanner === 'pending' && p.imageUrl)))
    return { id: 'attention', label: 'Revisar', icon: <TriangleAlert size={13} aria-hidden /> }
  return { id: 'ready', label: 'Pronta', icon: <Check size={13} aria-hidden /> }
}

const monthName = (id: string) => {
  const text = new Date(`${id}-15T12:00:00`).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const mainOrder: FormatId[] = ['portrait', 'square', 'story', 'banner']
const mainPiece = (campaign: Campaign) =>
  [...campaign.pieces].sort(
    (a, b) =>
      Number(Boolean(b.thumbUrl)) - Number(Boolean(a.thumbUrl)) ||
      mainOrder.indexOf(a.format) - mainOrder.indexOf(b.format),
  )[0]

/**
 * Criação com IA dentro de "Hoje": atalhos para criar, ideias recolhidas num botão e a galeria de
 * artes prontas, no jeito de um post de rede social (imagem, legenda e as outras peças embaixo).
 */
export function MarketingEngine({
  api,
  clinicName,
  brandName,
  logoUrl,
  today,
  onCreate,
}: {
  api: ClinicApi
  clinicName: string
  brandName: string
  logoUrl?: string | null
  today: string
  onCreate: Open
}) {
  const info = useClinicResource<AiInfo>(api, 'marketing/ai')
  const list = useClinicResource<{ canManage: boolean; campaigns: Campaign[] }>(
    api,
    'marketing/ai/campaigns',
  )
  const [open, setOpen] = useState<{ campaign: string; piece: string }>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [format, setFormat] = useState<FormatId | 'all'>('all')
  // The current month first; the owner can look back at any other.
  const [month, setMonth] = useState(today.slice(0, 7))
  const [ideasOpen, setIdeasOpen] = useState(false)
  const [redo, setRedo] = useState<Piece | null>(null)
  const signals = useWorkspaceSignals()
  const campaigns = useMemo(() => list.data?.campaigns ?? [], [list.data])
  const working = campaigns.some((campaign) => campaign.pieces.some((p) => pending(p.status)))
  const { reload } = list
  const refreshNotices = signals?.refresh
  // The notice on top follows what happens here (made, approved).
  useEffect(() => refreshNotices?.(), [working, refreshNotices])
  // While something is being made the list refreshes itself (this also keeps the server awake).
  useEffect(() => {
    if (!working) return
    const timer = window.setInterval(reload, 5000)
    return () => window.clearInterval(timer)
  }, [working, reload])

  const shown = useMemo(() => {
    const words = query.trim().toLocaleLowerCase('pt-BR')
    return campaigns.filter((item) => {
      if (month !== 'all' && item.createdAt.slice(0, 7) !== month) return false
      if (filter !== 'all' && stateOf(item).id !== filter) return false
      if (format !== 'all' && !item.pieces.some((p) => p.format === format)) return false
      if (!words) return true
      return `${item.title} ${item.caption} ${item.idea}`.toLocaleLowerCase('pt-BR').includes(words)
    })
  }, [campaigns, filter, format, query, month])
  const months = useMemo(
    () =>
      [...new Set([today.slice(0, 7), ...campaigns.map((item) => item.createdAt.slice(0, 7))])]
        .sort()
        .reverse(),
    [campaigns, today],
  )

  if (list.error && !list.data) return <LoadError message={list.error} onRetry={list.reload} />
  if (!list.data) return <SettingsSkeleton cards={2} />
  const canManage = list.data.canManage
  const services = info.data?.services ?? []
  const dates = upcomingDates(today, clinicName, services[0]?.name ?? 'um cuidado').slice(0, 4)
  const promotion = info.data?.promotions[0]
  const campaign = campaigns.find((item) => item.id === open?.campaign)
  const piece = campaign?.pieces.find((item) => item.id === open?.piece)
  const usage = info.data?.usage

  const starts = [
    {
      icon: ImageIcon,
      label: 'Arte para postar',
      hint: 'Feed, story ou status',
      run: () => onCreate('art'),
    },
    {
      icon: Type,
      label: 'Legenda e textos',
      hint: 'Post, WhatsApp e hashtags',
      run: () => onCreate('text'),
    },
    {
      icon: Layers,
      label: 'Campanha completa',
      hint: 'Várias peças juntas',
      run: () => onCreate('campaign'),
    },
    {
      icon: Columns2,
      label: 'Antes e depois',
      hint: 'Com fotos da cliente',
      run: () => onCreate('beforeAfter'),
    },
    {
      icon: RectangleHorizontal,
      label: 'Banner do app',
      hint: 'Aparece para as clientes',
      run: () => onCreate('banner'),
    },
  ]

  const ideas: { key: string; icon: ReactNode; title: string; meta: string; run: () => void }[] = [
    ...(promotion
      ? [
          {
            key: promotion.id,
            icon: <BadgePercent size={15} aria-hidden />,
            title: promotion.name,
            meta: 'Promoção no ar',
            run: () =>
              onCreate('campaign', {
                objective: 'promotion',
                serviceId: promotion.serviceIds[0],
                promotionId: promotion.id,
              }),
          },
        ]
      : []),
    ...dates.map((idea) => ({
      key: idea.title,
      icon: <CalendarHeart size={15} aria-hidden />,
      title: idea.title,
      meta: idea.date ? dayText(idea.date, { day: '2-digit', month: 'short' }) : 'Em breve',
      run: () =>
        onCreate('campaign', {
          objective: 'seasonal',
          occasion: idea.title.slice(0, 80),
          instructions: idea.caption.slice(0, 600),
        }),
    })),
    ...services.slice(0, 2).map((service) => ({
      key: service.id,
      icon: <ImageIcon size={15} aria-hidden />,
      title: service.name,
      meta: 'Divulgar',
      run: () => onCreate('art', { objective: 'service', serviceId: service.id }),
    })),
  ]

  return (
    <div className="mke">
      {canManage ? (
        <section className="mkg-create" aria-label="Criar com IA">
          <div className="mkg-create-head">
            <span className="mkg-create-mark" aria-hidden>
              <Wand size={18} />
            </span>
            <div>
              <h2 className={display.className}>O que vamos divulgar hoje?</h2>
              <p>
                A IA cria a arte inteira e os textos
                {usage
                  ? ` · ${Math.max(0, usage.imageLimit - usage.images)} de ${usage.imageLimit} artes no mês`
                  : ''}
                .
              </p>
            </div>
            {ideas.length ? (
              <button
                type="button"
                className="mkg-ideas-toggle"
                aria-expanded={ideasOpen}
                onClick={() => setIdeasOpen((value) => !value)}
              >
                <Lightbulb size={15} aria-hidden /> Ideias <em>{ideas.length}</em>
                <ChevronDown size={15} aria-hidden />
              </button>
            ) : null}
          </div>
          <div className="mkg-starts">
            {starts.map(({ icon: Icon, label, hint, run }) => (
              <button key={label} type="button" onClick={run}>
                <span aria-hidden>
                  <Icon size={18} />
                </span>
                <strong>{label}</strong>
                <small>{hint}</small>
              </button>
            ))}
          </div>
          {ideasOpen ? (
            <ul className="mkg-ideas">
              {ideas.map((idea) => (
                <li key={idea.key}>
                  <button type="button" onClick={idea.run}>
                    {idea.icon}
                    <strong>{idea.title}</strong>
                    <small>{idea.meta}</small>
                    <Wand size={13} aria-hidden className="mkg-ideas-go" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section className="mkg" aria-label="Suas artes">
        <header className="mkg-head">
          <h3 className={display.className}>
            <Images size={18} aria-hidden /> Suas artes
            <em>{campaigns.length}</em>
          </h3>
          {campaigns.length ? (
            <div className="mkg-head-tools">
              <SelectField
                ariaLabel="Mês"
                className="mkg-month"
                value={month}
                onChange={setMonth}
                options={[
                  ...months.map((id) => ({ id, label: monthName(id) })),
                  { id: 'all', label: 'Todos os meses' },
                ]}
              />
              <SearchInput
                ariaLabel="Buscar artes"
                placeholder="Buscar arte ou legenda"
                value={query}
                onChange={setQuery}
                className="mkg-search"
              />
            </div>
          ) : null}
        </header>
        {campaigns.length ? (
          <div className="mkg-filters">
            <Chips label="Situação" scroll value={filter} options={filters} onChange={setFilter} />
            <div className="mkg-formats" role="radiogroup" aria-label="Formato">
              {[{ id: 'all' as const, label: 'Todos' }, ...formatOptions].map((item) => {
                const Icon = item.id === 'all' ? Images : formatIcon[item.id]
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={format === item.id}
                    title={item.label}
                    onClick={() => setFormat(item.id)}
                  >
                    <Icon size={15} aria-hidden />
                    <span className="mk-sr">{item.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        {!campaigns.length ? (
          <div className="mkg-empty">
            <Images size={26} aria-hidden />
            <strong>Suas artes criadas com IA aparecem aqui.</strong>
            <small>Comece por uma arte para postar ou uma ideia acima.</small>
          </div>
        ) : !shown.length ? (
          <p className="mk-muted">
            {month !== 'all' && !campaigns.some((item) => item.createdAt.startsWith(month))
              ? `Nenhuma arte em ${monthName(month).toLowerCase()}.`
              : 'Nenhuma arte com esse filtro.'}
          </p>
        ) : (
          <div className="mkg-grid">
            {shown.map((item) => (
              <ArtCard
                key={item.id}
                api={api}
                campaign={item}
                brandName={brandName}
                logoUrl={logoUrl}
                canManage={canManage}
                canGenerate={Boolean(info.data?.enabled)}
                onOpen={(p) => setOpen({ campaign: item.id, piece: p.id })}
                onRedo={setRedo}
                onChanged={list.reload}
              />
            ))}
          </div>
        )}
      </section>

      {campaign && piece ? (
        <PieceModal
          whatsappEnabled={Boolean(info.data?.whatsappEnabled)}
          key={`${piece.id}-${piece.version}-${piece.appBanner}`}
          api={api}
          campaign={campaign}
          piece={piece}
          canManage={canManage}
          onClose={() => setOpen(undefined)}
          onChanged={list.reload}
          onRedo={() => {
            setOpen(undefined)
            setRedo(piece)
          }}
        />
      ) : null}
      {redo ? (
        <RedoModal
          api={api}
          piece={redo}
          onClose={() => setRedo(null)}
          onDone={() => {
            setRedo(null)
            list.reload()
            signals?.refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function ArtCard({
  api,
  campaign,
  brandName,
  logoUrl,
  canManage,
  canGenerate,
  onOpen,
  onRedo,
  onChanged,
}: {
  api: ClinicApi
  campaign: Campaign
  brandName: string
  logoUrl?: string | null
  canManage: boolean
  canGenerate: boolean
  onOpen: (piece: Piece) => void
  onRedo: (piece: Piece) => void
  onChanged: () => void
}) {
  const [copied, setCopied] = useState(false)
  const main = mainPiece(campaign)
  if (!main) return null
  const others = campaign.pieces.filter((p) => p.id !== main.id)
  const state = stateOf(campaign)
  const caption = main.caption || campaign.caption
  const missing = formatOptions.filter(
    (format) => !campaign.pieces.some((p) => p.format === format.id && p.status !== 'failed'),
  )
  const date = dayText(campaign.createdAt.slice(0, 10), { day: '2-digit', month: 'short' })

  return (
    <article className="mkg-card">
      <header className="mkg-card-head">
        <span className="mkg-avatar" aria-hidden>
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed or data URL
            <img src={logoUrl} alt="" />
          ) : (
            brandName.charAt(0)
          )}
        </span>
        <span className="mkg-card-who">
          <strong>{brandName}</strong>
          <small>
            {date}
            {main.appBanner ? ' · Banner do app' : ''}
          </small>
        </span>
        <span className="mkg-state" data-state={state.id}>
          {state.icon}
          {state.label}
        </span>
      </header>

      <Thumb piece={main} title={campaign.title} big onOpen={onOpen} />

      <div className="mkg-actions">
        <button
          type="button"
          aria-label="Baixar"
          title="Baixar"
          disabled={!main.downloadUrl}
          onClick={() => main.downloadUrl && window.location.assign(main.downloadUrl)}
        >
          <Download size={18} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={copied ? 'Legenda copiada' : 'Copiar legenda'}
          title="Copiar legenda"
          disabled={!caption}
          onClick={() =>
            void navigator.clipboard?.writeText(caption).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1800)
            })
          }
        >
          {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
        </button>
        {campaign.whatsapp ? (
          <a
            aria-label="Mandar no WhatsApp"
            title="Mandar no WhatsApp"
            href={`https://wa.me/?text=${encodeURIComponent(campaign.whatsapp)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <MessageCircle size={18} aria-hidden />
          </a>
        ) : null}
        {canManage && canGenerate && !pending(main.status) ? (
          <button
            type="button"
            className="mkg-redo"
            title="Refazer com uma observação"
            onClick={() => onRedo(main)}
          >
            <RefreshCw size={16} aria-hidden /> Refazer
          </button>
        ) : null}
      </div>

      <p className="mkg-caption">
        <strong>{campaign.title}</strong> {caption}
      </p>

      {others.length || (canManage && canGenerate && missing.length && main.imageUrl) ? (
        <div className="mkg-more">
          {others.map((p) => (
            <Thumb key={p.id} piece={p} title={campaign.title} onOpen={onOpen} />
          ))}
          {canManage && canGenerate && main.imageUrl
            ? missing.map((format) => {
                const Icon = formatIcon[format.id]
                return (
                  <button
                    key={format.id}
                    type="button"
                    className="mkg-add"
                    title={`Gerar também: ${format.label}`}
                    onClick={() =>
                      void api
                        .post(`marketing/ai/campaigns/${campaign.id}/materials`, {
                          formats: [format.id],
                        })
                        .then(onChanged)
                        .catch((reason) =>
                          showToast(
                            apiMessage(reason instanceof ClinicApiError ? reason.message : ''),
                            'error',
                          ),
                        )
                    }
                  >
                    <Icon size={15} aria-hidden />
                    <span>+ {shortFormat[format.id]}</span>
                  </button>
                )
              })
            : null}
        </div>
      ) : null}
    </article>
  )
}

function Thumb({
  piece,
  title,
  big,
  onOpen,
}: {
  piece: Piece
  title: string
  big?: boolean
  onOpen: (piece: Piece) => void
}) {
  const format = formatOf(piece.format)
  const Icon = formatIcon[piece.format]
  return (
    <button
      type="button"
      className={big ? 'mkg-thumb is-big' : 'mkg-thumb'}
      data-wait={pending(piece.status) || undefined}
      style={{ aspectRatio: big ? (piece.format === 'banner' ? '2 / 1' : '4 / 5') : format.ratio }}
      disabled={!piece.imageUrl}
      title={format.label}
      onClick={() => onOpen(piece)}
    >
      {piece.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={piece.thumbUrl} alt={`${title}, ${format.label}`} loading="lazy" />
      ) : (
        <span className={pending(piece.status) ? 'mkg-wait' : 'mke-fail'}>
          {pending(piece.status) ? (
            <AnalyzingImage
              className={big ? 'mkg-analyzing' : 'mkg-analyzing is-small'}
              label={statusText[piece.status]}
            />
          ) : null}
          {big
            ? piece.status === 'failed'
              ? (errorText[piece.errorCode ?? ''] ?? statusText.failed)
              : statusText[piece.status]
            : null}
        </span>
      )}
      <span className="mkg-format" aria-hidden>
        <Icon size={12} />
        {big ? format.label : null}
      </span>
    </button>
  )
}

const redoIdeas = [
  'Menos texto',
  'Outra foto',
  'Cores mais fortes',
  'Mais clean',
  'Letras maiores',
  'Sem pessoas',
]

function RedoModal({
  api,
  piece,
  onClose,
  onDone,
}: {
  api: ClinicApi
  piece: Piece
  onClose: () => void
  onDone: () => void
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [requestKey] = useState(() => crypto.randomUUID())
  async function submit() {
    setBusy(true)
    try {
      await api.post(`marketing/ai/generations/${piece.id}/redo`, {
        note: note.trim(),
        requestKey,
      })
      showToast('Refazendo a arte. A nova aparece em cerca de um minuto.', 'info')
      onDone()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
      setBusy(false)
    }
  }
  return (
    <QuickModal
      isOpen
      size="md"
      className="mk-modal mke-modal"
      onOpenChange={(open) => !open && onClose()}
      title="Refazer a arte"
      subtitle="Diga o que mudar. A IA cria outra versão e a atual continua guardada."
      footer={
        <>
          <Button variant="secondary" onPress={onClose}>
            Cancelar
          </Button>
          <Button isDisabled={busy || !note.trim()} onPress={() => void submit()}>
            <RefreshCw size={16} aria-hidden /> {busy ? 'Enviando…' : 'Refazer'}
          </Button>
        </>
      }
    >
      <div className="mk-form">
        <div className="mkg-redo-view">
          {piece.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={piece.thumbUrl} alt="Arte atual" />
          ) : null}
          <TextAreaField
            label="O que você quer diferente?"
            rows={4}
            maxLength={500}
            placeholder="Ex.: fundo mais claro, sem a mulher na foto, título maior."
            value={note}
            onChange={setNote}
          />
        </div>
        <Chips
          label="Sugestões"
          multiple
          value={[]}
          options={redoIdeas.map((id) => ({ id, label: `+ ${id}` }))}
          onChange={(id) =>
            setNote((current) => (current.trim() ? `${current.trim()}; ${id.toLowerCase()}` : id))
          }
        />
      </div>
    </QuickModal>
  )
}

const editable = [
  ['kicker', 'Chapéu'],
  ['headline', 'Título'],
  ['accent', 'Destaque'],
  ['subtitle', 'Apoio'],
  ['price', 'Preço'],
  ['oldPrice', 'Preço anterior'],
  ['discount', 'Desconto'],
  ['date', 'Data'],
  ['cta', 'Chamada'],
  ['contact', 'Contato'],
  ['brand', 'Assinatura'],
] as const

const reasons = [
  'Cores',
  'Composição',
  'Foto',
  'Texto da arte',
  'Muito texto',
  'Cara de IA',
  'Não parece a marca',
]

type Creative = Record<string, unknown> & { id: string }

function PieceModal({
  whatsappEnabled,
  api,
  campaign,
  piece,
  canManage,
  onClose,
  onChanged,
  onRedo,
}: {
  whatsappEnabled: boolean
  api: ClinicApi
  campaign: Campaign
  piece: Piece
  canManage: boolean
  onClose: () => void
  onChanged: () => void
  onRedo: () => void
}) {
  const [posting, setPosting] = useState(false)
  const [picking, setPicking] = useState(false)
  const [recipient, setRecipient] = useState<{ client: ClientChoice; key: string }>()
  async function sendCreative() {
    if (!recipient || busy) return
    setBusy(true)
    try {
      const result = await api.post<{ status: string }>('whatsapp/creative', {
        clientId: recipient.client.id,
        generationId: piece.id,
        requestKey: recipient.key,
      })
      showToast(
        result.status === 'accepted'
          ? 'Envio aceito pelo WhatsApp.'
          : 'Envio já registrado. Confira a conversa antes de repetir.',
      )
      setPicking(false)
      setRecipient(undefined)
    } catch {
      showToast(
        'Confira se a cliente está habilitada para o piloto e se o canal está conectado.',
        'error',
      )
    } finally {
      setBusy(false)
    }
  }
  const [editing, setEditing] = useState(false)
  const [content, setContent] = useState<Record<string, string>>(piece.content ?? {})
  const [color, setColor] = useState(piece.palette?.primary ?? '')
  const [rating, setRating] = useState(piece.rating)
  const [tags, setTags] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState('')
  const caption = piece.caption || campaign.caption

  async function run(work: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await work()
      showToast(done)
      onChanged()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function setApproval(status: 'approved' | 'draft') {
    const { creatives } = await api.get<{ creatives: Creative[] }>('marketing/creatives')
    const found = creatives.find((item) => item.id === piece.creativeId)
    if (!found) throw new Error('missing')
    const keys = [
      'title',
      'kind',
      'source',
      'caption',
      'hashtags',
      'prompt',
      'notes',
      'variables',
      'mediaItemId',
      'postId',
    ]
    await api.put(`marketing/creatives/${found.id}`, {
      ...Object.fromEntries(keys.map((key) => [key, found[key]])),
      status,
    })
  }

  async function share() {
    try {
      const blob = await (await fetch(piece.imageUrl!)).blob()
      const file = new File([blob], `luminix-${piece.format}.jpg`, { type: 'image/jpeg' })
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: caption })
        return
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
    }
    // No file sharing here: the download link does the job.
    window.location.assign(piece.downloadUrl!)
  }

  const copy = (label: string, text: string) =>
    void navigator.clipboard?.writeText(text).then(() => setCopied(label))

  const vote = (value: 1 | -1, chosen = tags) => {
    setRating(value)
    void run(
      () =>
        api.post(`marketing/ai/generations/${piece.id}/feedback`, { rating: value, tags: chosen }),
      'Anotado. As próximas peças levam isso em conta.',
    )
  }

  return (
    <QuickModal
      isOpen
      size="xl"
      className="mk-modal mke-modal"
      onOpenChange={(open) => !open && onClose()}
      title={campaign.title}
      subtitle={formatOf(piece.format).label}
      footer={
        <>
          <Button variant="secondary" onPress={() => window.location.assign(piece.downloadUrl!)}>
            <Download size={16} aria-hidden /> Baixar
          </Button>
          <Button variant="secondary" onPress={() => void share()}>
            Compartilhar
          </Button>
          {canManage && piece.format !== 'banner' ? (
            <Button variant="secondary" onPress={() => setPosting(true)}>
              <InstagramGlyph /> Publicar
            </Button>
          ) : null}
          {canManage ? (
            <Button variant="secondary" onPress={onRedo}>
              <RefreshCw size={16} aria-hidden /> Refazer
            </Button>
          ) : null}
          {canManage && piece.appBanner ? (
            <Button
              isDisabled={busy}
              onPress={() => {
                const approved = piece.appBanner !== 'approved'
                void run(
                  async () => {
                    await api.post(`marketing/ai/app-banners/${piece.id}`, { approved })
                    if (approved && piece.creativeId) await setApproval('approved')
                  },
                  approved
                    ? 'Banner aprovado. Aparece para as clientes em cerca de um minuto.'
                    : 'Banner retirado do app.',
                )
              }}
            >
              <Check size={16} aria-hidden />
              {piece.appBanner === 'approved' ? 'Tirar do app' : 'Aprovar e mostrar no app'}
            </Button>
          ) : canManage && piece.creativeId ? (
            <Button
              isDisabled={busy}
              onPress={() =>
                void run(
                  () => setApproval(piece.approval === 'approved' ? 'draft' : 'approved'),
                  piece.approval === 'approved' ? 'Voltou para rascunho.' : 'Peça aprovada.',
                )
              }
            >
              <Check size={16} aria-hidden />
              {piece.approval === 'approved' ? 'Desaprovar' : 'Aprovar'}
            </Button>
          ) : null}
        </>
      }
    >
      {posting ? (
        <InstagramPublishModal
          api={api}
          generationId={piece.id}
          format={piece.format}
          imageUrl={piece.imageUrl!}
          caption={caption}
          onClose={() => setPosting(false)}
        />
      ) : null}
      <div className="mke-view">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={piece.imageUrl!} alt={`${campaign.title}, ${formatOf(piece.format).label}`} />
        </div>
        <div className="mk-form">
          {whatsappEnabled && canManage && piece.approval === 'approved' && (
            <div>
              <Button variant="secondary" onPress={() => setPicking(!picking)}>
                Enviar por WhatsApp
              </Button>
              {picking && (
                <>
                  <ClientPicker
                    api={api}
                    onPick={(client) => setRecipient({ client, key: crypto.randomUUID() })}
                  />
                  {recipient && (
                    <Button
                      isDisabled={
                        busy ||
                        !recipient.client.contact_phone ||
                        !recipient.client.marketing_opt_in
                      }
                      onPress={() => void sendCreative()}
                    >
                      Enviar para {recipient.client.display_name}
                    </Button>
                  )}
                  {recipient && !recipient.client.marketing_opt_in && (
                    <p>Esta cliente não autorizou mensagens de Marketing.</p>
                  )}
                </>
              )}
            </div>
          )}
          {piece.issues.length ? (
            <ul className="mke-issues">
              {piece.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          ) : null}
          {caption ? (
            <>
              <span className="mk-label">Legenda</span>
              <p className="mke-caption">{caption}</p>
              <div className="mk-row">
                <Button size="sm" variant="secondary" onPress={() => copy('caption', caption)}>
                  <Copy size={14} aria-hidden />
                  {copied === 'caption' ? 'Copiada' : 'Copiar legenda'}
                </Button>
                {campaign.whatsapp ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() =>
                      window.open(
                        `https://wa.me/?text=${encodeURIComponent(campaign.whatsapp)}`,
                        '_blank',
                        'noopener',
                      )
                    }
                  >
                    <MessageCircle size={14} aria-hidden /> Mensagem no WhatsApp
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}

          {canManage && piece.editable ? (
            editing ? (
              <>
                {editable
                  .filter(([role]) => piece.content?.[role] !== undefined)
                  .map(([role, label]) => (
                    <TextInputField
                      key={role}
                      label={label}
                      maxLength={120}
                      value={(content[role] ?? '').replaceAll('\n', ' / ')}
                      onChange={(value) =>
                        setContent((current) => ({
                          ...current,
                          [role]: value.replaceAll(' / ', '\n'),
                        }))
                      }
                    />
                  ))}
                <TextInputField
                  label="Cor principal (código)"
                  value={color}
                  onChange={setColor}
                  maxLength={7}
                  placeholder="#c2255c"
                />
                <Button
                  isDisabled={busy}
                  onPress={() =>
                    void run(
                      () =>
                        api.put(`marketing/ai/generations/${piece.id}`, {
                          version: piece.version,
                          content,
                          ...(/^#[0-9a-f]{6}$/i.test(color) ? { palette: { primary: color } } : {}),
                        }),
                      'Peça atualizada, sem gerar outra imagem.',
                    )
                  }
                >
                  {busy ? 'Montando…' : 'Salvar alterações'}
                </Button>
              </>
            ) : (
              <Button variant="secondary" onPress={() => setEditing(true)}>
                <Pencil size={15} aria-hidden /> Editar textos e cor
              </Button>
            )
          ) : null}

          {canManage ? (
            <>
              <span className="mk-label">Gostou?</span>
              <div className="mk-row">
                <Button
                  size="sm"
                  variant={rating === 1 ? 'primary' : 'secondary'}
                  onPress={() => vote(1, [])}
                >
                  <ThumbsUp size={14} aria-hidden /> Gostei
                </Button>
                <Button
                  size="sm"
                  variant={rating === -1 ? 'primary' : 'secondary'}
                  onPress={() => vote(-1)}
                >
                  <ThumbsDown size={14} aria-hidden /> Não gostei
                </Button>
              </div>
              {rating === -1 ? (
                <Chips
                  label="O que não agradou"
                  multiple
                  value={tags}
                  options={reasons.map((id) => ({ id, label: id }))}
                  onChange={(id) => {
                    const next = tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id]
                    setTags(next)
                    vote(-1, next)
                  }}
                />
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </QuickModal>
  )
}
