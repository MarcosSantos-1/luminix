'use client'

import { Button } from '@heroui/react'
import {
  Archive,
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
  MessageCircle,
  Pencil,
  RectangleHorizontal,
  RectangleVertical,
  RefreshCw,
  Smartphone,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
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

const monthName = (id: string) => {
  const text = new Date(`${id}-15T12:00:00`).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Where each art goes. One tab at a time, every card the same size. */
type Shelf = FormatId
const shelves: { id: Shelf; label: string; hint: string; icon: typeof Square }[] = [
  { id: 'portrait', label: 'Instagram · Feed', hint: 'Post vertical 4:5', icon: RectangleVertical },
  { id: 'story', label: 'Instagram · Stories', hint: 'Tela cheia 9:16', icon: Smartphone },
  { id: 'square', label: 'WhatsApp · Posts', hint: 'Quadrado 1:1', icon: MessageCircle },
]
type Art = { campaign: Campaign; piece: Piece }

/**
 * Criação com IA dentro de "Hoje": atalhos para criar, ideias recolhidas num botão e a galeria de
 * artes prontas, no jeito de um post de rede social (imagem, legenda e as outras peças embaixo).
 */
export function MarketingEngine({
  api,
  clinicName,
  today,
  onCreate,
}: {
  api: ClinicApi
  clinicName: string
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
  const [shelf, setShelf] = useState<Shelf>('portrait')
  const [archive, setArchive] = useState(false)
  const [bannerShelf, setBannerShelf] = useState<'live' | 'off' | 'archived'>('live')
  const [removing, setRemoving] = useState<Art | null>(null)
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

  const arts = useMemo(() => {
    const words = query.trim().toLocaleLowerCase('pt-BR')
    return campaigns
      .filter((item) => month === 'all' || item.createdAt.slice(0, 7) === month)
      .filter(
        (item) =>
          !words ||
          `${item.title} ${item.caption} ${item.idea}`.toLocaleLowerCase('pt-BR').includes(words),
      )
      .flatMap((campaign) => campaign.pieces.map((piece) => ({ campaign, piece })))
  }, [campaigns, query, month])
  const shown = arts.filter(
    (art) => art.piece.format === shelf && Boolean(art.piece.archived) === archive,
  )
  const bannerState = (art: Art) =>
    art.piece.archived ? 'archived' : art.piece.appBanner === 'approved' ? 'live' : 'off'
  const banners = campaigns
    .flatMap((campaign) => campaign.pieces.map((piece) => ({ campaign, piece })))
    .filter((art) => art.piece.format === 'banner')
  const shownBanners = banners.filter((art) => bannerState(art) === bannerShelf)
  const archivedCount = arts.filter(
    (art) => art.piece.format === shelf && art.piece.archived,
  ).length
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

      <section className="mkg mkg-banners" aria-label="Banners do app">
        <header className="mkg-head">
          <h3 className={display.className}>
            <RectangleHorizontal size={18} aria-hidden /> Banners do app
          </h3>
          <small className="mk-muted">Aparecem para as clientes no app e na área do cliente.</small>
        </header>
        <div className="mkg-shelves is-three" role="tablist" aria-label="Situação dos banners">
          {(
            [
              ['live', 'No app agora', 'Ativos, as clientes veem'],
              ['off', 'Fora do app', 'Criados, ainda não aprovados'],
              ['archived', 'Arquivados', 'Locação ou promoção acabou'],
            ] as const
          ).map(([id, label, hint]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={bannerShelf === id}
              onClick={() => setBannerShelf(id)}
            >
              <strong>{label}</strong>
              <small>{hint}</small>
              <em>{banners.filter((art) => bannerState(art) === id).length}</em>
            </button>
          ))}
        </div>
        {shownBanners.length ? (
          <div className="mkg-grid">
            {shownBanners.map(({ campaign: item, piece: art }) => (
              <ArtCard
                key={art.id}
                api={api}
                campaign={item}
                piece={art}
                canManage={canManage}
                canGenerate={Boolean(info.data?.enabled)}
                onOpen={() => setOpen({ campaign: item.id, piece: art.id })}
                onRedo={() => setRedo(art)}
                onRemove={() => setRemoving({ campaign: item, piece: art })}
                onChanged={list.reload}
              />
            ))}
          </div>
        ) : (
          <p className="mk-muted mkg-banners-none">
            {bannerShelf === 'live'
              ? 'Nenhum banner no app agora. Aprove um em “Fora do app” ou crie em “Banner do app”.'
              : bannerShelf === 'off'
                ? 'Nenhum banner esperando aprovação.'
                : 'Nenhum banner arquivado.'}
          </p>
        )}
      </section>

      <section className="mkg" aria-label="Suas artes">
        <header className="mkg-head">
          <h3 className={display.className}>
            <Images size={18} aria-hidden /> Suas artes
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
                placeholder="Buscar arte"
                value={query}
                onChange={setQuery}
                className="mkg-search"
              />
            </div>
          ) : null}
        </header>
        <div className="mkg-shelves" role="tablist" aria-label="Onde a arte vai">
          {shelves.map(({ id, label, hint, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={shelf === id}
              onClick={() => {
                setShelf(id)
                setArchive(false)
              }}
            >
              <Icon size={18} aria-hidden />
              <strong>{label}</strong>
              <small>{hint}</small>
              <em>{arts.filter((art) => art.piece.format === id && !art.piece.archived).length}</em>
            </button>
          ))}
        </div>
        {archivedCount || archive ? (
          <button type="button" className="mkg-archive" onClick={() => setArchive(!archive)}>
            <Archive size={14} aria-hidden />
            {archive ? 'Voltar para os ativos' : `Ver arquivados (${archivedCount})`}
          </button>
        ) : null}

        {!shown.length ? (
          <div className="mkg-empty">
            <Images size={26} aria-hidden />
            <strong>Nenhuma arte aqui {month === 'all' ? 'ainda' : 'neste mês'}.</strong>
            <small>Crie pelos atalhos acima ou escolha outro mês.</small>
          </div>
        ) : (
          <div className="mkg-grid">
            {shown.map(({ campaign: item, piece: art }) => (
              <ArtCard
                key={art.id}
                api={api}
                campaign={item}
                piece={art}
                canManage={canManage}
                canGenerate={Boolean(info.data?.enabled)}
                onOpen={() => setOpen({ campaign: item.id, piece: art.id })}
                onRedo={() => setRedo(art)}
                onRemove={() => setRemoving({ campaign: item, piece: art })}
                onChanged={list.reload}
              />
            ))}
          </div>
        )}
      </section>

      {removing ? (
        <QuickModal
          isOpen
          size="md"
          className="mk-modal"
          onOpenChange={(value) => !value && setRemoving(null)}
          title="Excluir esta arte?"
          subtitle={
            removing.piece.appBanner === 'approved'
              ? 'Ela sai daqui e também do app das clientes.'
              : 'Ela some da sua galeria.'
          }
          footer={
            <>
              <Button variant="secondary" onPress={() => setRemoving(null)}>
                Cancelar
              </Button>
              <Button
                className="mkg-danger"
                onPress={() => {
                  const target = removing.piece.id
                  setRemoving(null)
                  void api
                    .del(`marketing/ai/generations/${target}`)
                    .then(() => {
                      showToast('Arte excluída.')
                      setOpen(undefined)
                      reload()
                    })
                    .catch(() => showToast('Não foi possível excluir. Tente de novo.', 'error'))
                }}
              >
                <Trash2 size={15} aria-hidden /> Excluir
              </Button>
            </>
          }
        >
          <p className="mk-muted">{removing.campaign.title}</p>
        </QuickModal>
      ) : null}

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
          onRemove={() => setRemoving({ campaign, piece })}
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
  piece,
  canManage,
  canGenerate,
  onOpen,
  onRedo,
  onRemove,
  onChanged,
}: {
  api: ClinicApi
  campaign: Campaign
  piece: Piece
  canManage: boolean
  canGenerate: boolean
  onOpen: () => void
  onRedo: () => void
  onRemove: () => void
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const banner = piece.format === 'banner'
  const waiting = pending(piece.status)
  const state = waiting
    ? { id: 'working', label: 'Gerando' }
    : piece.status === 'failed'
      ? { id: 'attention', label: 'Não deu certo' }
      : piece.archived
        ? { id: 'off', label: 'Arquivado' }
        : !banner
          ? null
          : piece.appBanner === 'approved'
            ? { id: 'app', label: 'No app' }
            : piece.appBanner === 'removed'
              ? { id: 'off', label: 'Reprovado' }
              : { id: 'attention', label: 'Aguardando' }

  async function decide(approved: boolean) {
    setBusy(true)
    try {
      await api.post(`marketing/ai/app-banners/${piece.id}`, { approved })
      showToast(approved ? 'Banner no app das clientes.' : 'Banner fora do app.')
      onChanged()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className={`mkg-card${banner ? ' is-wide' : ''}`}>
      <button type="button" className="mkg-frame" disabled={!piece.imageUrl} onClick={onOpen}>
        {piece.thumbUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- blurred backdrop */}
            <img className="mkg-frame-back" src={piece.thumbUrl} alt="" aria-hidden />
            {/* eslint-disable-next-line @next/next/no-img-element -- signed URL */}
            <img
              src={piece.thumbUrl}
              alt={`${campaign.title}, ${formatOf(piece.format).label}`}
              loading="lazy"
            />
          </>
        ) : (
          <span className={waiting ? 'mkg-wait' : 'mke-fail'}>
            {waiting ? (
              <AnalyzingImage className="mkg-analyzing" label={statusText[piece.status]} />
            ) : null}
            {piece.status === 'failed'
              ? (errorText[piece.errorCode ?? ''] ?? statusText.failed)
              : statusText[piece.status]}
          </span>
        )}
        {state ? (
          <span className="mkg-state" data-state={state.id}>
            {state.label}
          </span>
        ) : null}
      </button>
      <div className="mkg-info">
        <strong title={campaign.title}>{campaign.title}</strong>
        <small>
          {dayText(campaign.createdAt.slice(0, 10), { day: '2-digit', month: 'short' })}
        </small>
      </div>
      {banner && canManage && piece.imageUrl && !piece.archived ? (
        <div className="mkg-decide">
          <button
            type="button"
            className="is-yes"
            disabled={busy || piece.appBanner === 'approved'}
            onClick={() => void decide(true)}
          >
            <ThumbsUp size={14} aria-hidden /> Aprovar
          </button>
          <button
            type="button"
            disabled={busy || piece.appBanner === 'removed'}
            onClick={() => void decide(false)}
          >
            <ThumbsDown size={14} aria-hidden /> Reprovar
          </button>
        </div>
      ) : null}
      <div className="mkg-actions">
        <button
          type="button"
          aria-label="Baixar"
          title="Baixar"
          disabled={!piece.downloadUrl}
          onClick={() => piece.downloadUrl && window.location.assign(piece.downloadUrl)}
        >
          <Download size={17} aria-hidden />
        </button>
        {canManage && canGenerate && !waiting ? (
          <button type="button" aria-label="Refazer" title="Refazer" onClick={onRedo}>
            <RefreshCw size={17} aria-hidden />
          </button>
        ) : null}
        {canManage && !waiting ? (
          <button
            type="button"
            className="is-danger"
            aria-label="Excluir arte"
            title="Excluir"
            onClick={onRemove}
          >
            <Trash2 size={17} aria-hidden />
          </button>
        ) : null}
      </div>
    </article>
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

function PieceModal({
  whatsappEnabled,
  api,
  campaign,
  piece,
  canManage,
  onClose,
  onChanged,
  onRedo,
  onRemove,
}: {
  whatsappEnabled: boolean
  api: ClinicApi
  campaign: Campaign
  piece: Piece
  canManage: boolean
  onClose: () => void
  onChanged: () => void
  onRedo: () => void
  onRemove: () => void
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
  const banner = piece.format === 'banner'
  // Banners are only a picture: no caption, no message.
  const caption = banner ? '' : piece.caption || campaign.caption
  const missing = formatOptions.filter(
    (format) => !campaign.pieces.some((p) => p.format === format.id && p.status !== 'failed'),
  )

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
          {canManage ? (
            <Button variant="secondary" onPress={onRemove}>
              <Trash2 size={16} aria-hidden /> Excluir
            </Button>
          ) : null}
          {canManage && banner && !piece.archived ? (
            <Button
              isDisabled={busy}
              onPress={() => {
                const approved = piece.appBanner !== 'approved'
                void run(
                  () => api.post(`marketing/ai/app-banners/${piece.id}`, { approved }),
                  approved
                    ? 'Banner aprovado. Aparece para as clientes em cerca de um minuto.'
                    : 'Banner retirado do app.',
                )
              }}
            >
              <Check size={16} aria-hidden />
              {piece.appBanner === 'approved' ? 'Tirar do app' : 'Aprovar e mostrar no app'}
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
          {whatsappEnabled && canManage && !banner && piece.creativeId && (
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

          {canManage && missing.length && piece.imageUrl ? (
            <>
              <span className="mk-label">Gerar também</span>
              <div className="mk-row">
                {missing.map((format) => (
                  <Button
                    key={format.id}
                    size="sm"
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() =>
                      void run(
                        () =>
                          api.post(`marketing/ai/campaigns/${campaign.id}/materials`, {
                            formats: [format.id],
                          }),
                        'Gerando. Aparece na galeria em cerca de um minuto.',
                      )
                    }
                  >
                    + {format.label}
                  </Button>
                ))}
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
