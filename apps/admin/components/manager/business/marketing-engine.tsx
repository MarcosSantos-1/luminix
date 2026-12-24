'use client'

import { createPortal } from 'react-dom'
import { Button, Spinner } from '@heroui/react'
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
import { bannerFacts, BannerSwitch } from './marketing-banner-switch'
import { ZoomImage } from './marketing-lightbox'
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
  topSlot,
}: {
  /** Top of the page, where banners waiting for approval are drawn. */
  topSlot?: HTMLElement | null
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
  // The notice on top follows what happens here (made, turned on).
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
    art.piece.archived
      ? 'archived'
      : art.piece.appBanner === 'approved'
        ? 'live'
        : art.piece.appBanner === 'removed'
          ? 'off'
          : 'pending'
  const banners = campaigns
    .flatMap((campaign) => campaign.pieces.map((piece) => ({ campaign, piece })))
    .filter((art) => art.piece.format === 'banner')
  const shownBanners = banners.filter((art) => bannerState(art) === bannerShelf)
  // Waiting for approval (or still being made): they come first on the page.
  const awaiting = banners.filter((art) => bannerState(art) === 'pending')
  const aloneOnApp = (piece: Piece) =>
    !banners.some(
      ({ piece: other }) =>
        other.id !== piece.id &&
        bannerState({ piece: other } as Art) === 'live' &&
        other.rentalBanner &&
        other.bannerUntil === piece.bannerUntil,
    )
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

  const bannerCard = ({ campaign: item, piece: art }: Art) => (
    <ArtCard
      key={art.id}
      api={api}
      campaign={item}
      piece={art}
      canManage={list.data?.canManage === true}
      canGenerate={Boolean(info.data?.enabled)}
      alone={aloneOnApp(art)}
      onOpen={() => setOpen({ campaign: item.id, piece: art.id })}
      onRedo={() => setRedo(art)}
      onRemove={() => setRemoving({ campaign: item, piece: art })}
      onChanged={list.reload}
    />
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
      {topSlot && awaiting.length
        ? createPortal(
            <section className="mkg mkg-approvals" aria-label="Banners aguardando aprovação">
              <header className="mkg-head">
                <h3 className={display.className}>
                  <RectangleHorizontal size={18} aria-hidden /> Aguardando sua aprovação
                </h3>
                <small className="mk-muted">
                  Só depois de aprovado o banner aparece para as clientes.
                </small>
              </header>
              <div className="mkg-grid">{awaiting.map(bannerCard)}</div>
            </section>,
            topSlot,
          )
        : null}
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
                  ? ` · ${Math.max(0, usage.imageLimit - usage.images)} de ${usage.imageLimit} criativos no mês`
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
      {canManage && usage ? (
        <section className="mkg-quota" aria-label="Artes do mês">
          <div
            className="mkg-quota-ring"
            aria-hidden
            style={{
              ['--used' as string]: `${Math.min(100, (usage.images / Math.max(1, usage.imageLimit)) * 100)}%`,
            }}
          >
            <strong>{Math.max(0, usage.imageLimit - usage.images)}</strong>
            <small>de {usage.imageLimit}</small>
          </div>
          <div>
            <h3>
              <ImageIcon size={16} aria-hidden /> {usage.imageLimit} criativos por mês
            </h3>
            <p>
              {usage.images >= usage.imageLimit
                ? 'Sem créditos para novas artes até o dia 1º. Ajustes já incluídos, textos e legendas continuam disponíveis.'
                : `Restam ${Math.max(0, usage.imageLimit - usage.images)} criativos até o fim do mês. Cada crédito inclui todos os formatos e o primeiro ajuste. A cada dois ajustes adicionais, você usa mais um crédito. Textos, legendas e ideias continuam livres.`}
            </p>
          </div>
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
              ['off', 'Fora do app', 'Prontos, as clientes não veem'],
              ['archived', 'Arquivados', 'Arquivados ou já encerrados'],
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
          <div className="mkg-grid">{shownBanners.map(bannerCard)}</div>
        ) : (
          <p className="mk-muted mkg-banners-none">
            {bannerShelf === 'live'
              ? 'Nenhum banner no app agora. Ligue um em “Fora do app” ou crie em “Banner do app”.'
              : bannerShelf === 'off'
                ? 'Nenhum banner fora do app.'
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
                alone={aloneOnApp(art)}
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
          alone={aloneOnApp(piece)}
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
  alone,
  onOpen,
  onRedo,
  onRemove,
  onChanged,
}: {
  api: ClinicApi
  campaign: Campaign
  piece: Piece
  alone: boolean
  canManage: boolean
  canGenerate: boolean
  onOpen: () => void
  onRedo: () => void
  onRemove: () => void
  onChanged: () => void
}) {
  const banner = piece.format === 'banner'
  const facts = bannerFacts(piece)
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
              ? { id: 'off', label: 'Fora do app' }
              : { id: 'working', label: 'Aguardando aprovação' }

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
      {banner ? (
        <div className="mkg-banner">
          {facts.until ? <small>{facts.until}</small> : null}
          {facts.active ? <small>{facts.active}</small> : null}
          {canManage ? <BannerDecision api={api} piece={piece} onChanged={onChanged} /> : null}
          {canManage &&
          piece.imageUrl &&
          !piece.archived &&
          (piece.appBanner === 'approved' || piece.appBanner === 'removed') ? (
            <BannerSwitch api={api} piece={piece} alone={alone} onChanged={onChanged} />
          ) : null}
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

/** Approve or reject a new banner; archive or restore one that is off the app. */
function BannerDecision({
  api,
  piece,
  onChanged,
}: {
  api: ClinicApi
  piece: Piece
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const waitingDecision =
    !piece.archived && piece.appBanner !== 'approved' && piece.appBanner !== 'removed'
  async function send(path: string, body: object, done: string) {
    setBusy(true)
    try {
      await api.post(`marketing/ai/app-banners/${piece.id}${path}`, body)
      showToast(done)
      onChanged()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setBusy(false)
    }
  }
  const archive = (archived: boolean) =>
    void send('/archive', { archived }, archived ? 'Banner arquivado.' : 'Banner restaurado.')

  if (waitingDecision)
    return piece.imageUrl ? (
      <div className="mkg-decision">
        <Button
          size="sm"
          isDisabled={busy}
          onPress={() => void send('', { approved: true }, 'Banner aprovado: já está no app.')}
        >
          <Check size={15} aria-hidden /> Aprovar
        </Button>
        <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => archive(true)}>
          <Archive size={15} aria-hidden /> Não aprovar
        </Button>
      </div>
    ) : null
  if (piece.archivedByHand)
    return (
      <div className="mkg-decision">
        <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => archive(false)}>
          Restaurar
        </Button>
      </div>
    )
  return piece.appBanner === 'removed' && !piece.archived ? (
    <div className="mkg-decision">
      <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => archive(true)}>
        <Archive size={15} aria-hidden /> Arquivar
      </Button>
    </div>
  ) : null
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
        <p>
          O primeiro ajuste do mês está incluído na criação. O segundo usa mais um crédito e inclui
          o terceiro.
        </p>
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

function PieceModal({
  alone,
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
  alone: boolean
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
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState('')
  const banner = piece.format === 'banner'
  // Banners are only a picture: no caption, no message.
  const caption = banner ? '' : piece.caption || campaign.caption
  const facts = bannerFacts(piece)
  const [draft, setDraft] = useState<string | null>(null)
  const [rewriting, setRewriting] = useState(false)
  const [sending, setSending] = useState(false)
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

  async function rewrite() {
    setRewriting(true)
    try {
      const result = await api.post<{ captions: string[]; hashtags: string[] }>(
        'marketing/ai/captions',
        {
          objective: 'free',
          instructions:
            `Escreva outra legenda para a arte “${campaign.title}”, diferente desta: ${caption}`.slice(
              0,
              600,
            ),
        },
      )
      const next = [result.captions[0], result.hashtags.join(' ')].filter(Boolean).join('\n\n')
      if (!result.captions[0]) throw new Error('empty')
      setDraft(next.slice(0, 2200))
      showToast('Nova legenda pronta. Confira e salve.', 'info')
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setRewriting(false)
    }
  }

  async function sendToWhatsApp() {
    setSending(true)
    showToast('A arte vai ser compartilhada no WhatsApp…', 'info')
    try {
      const sent = await api
        .post<{ status: string; phone?: string }>('whatsapp/creative-to-space', {
          generationId: piece.id,
          requestKey: crypto.randomUUID(),
        })
        .catch(() => null)
      if (sent?.status === 'accepted') {
        showToast(`Compartilhada: chega no WhatsApp do espaço (final ${sent.phone}).`)
        return
      }
      await shareFromDevice()
    } finally {
      setSending(false)
    }
  }

  /** Without a connected number the device itself shares: it can't be sent for her. */
  async function shareFromDevice() {
    try {
      const blob = await (await fetch(piece.imageUrl!)).blob()
      const file = new File([blob], `luminix-${piece.format}.jpg`, { type: 'image/jpeg' })
      if (navigator.canShare?.({ files: [file] })) {
        showToast('Escolha o WhatsApp na lista para enviar a arte.', 'info')
        await navigator.share({ files: [file], text: caption })
        return
      }
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
    }
    showToast('Este aparelho não envia o arquivo direto: baixamos a arte para você anexar.', 'info')
    window.location.assign(piece.downloadUrl!)
  }

  const copy = (label: string, text: string) =>
    void navigator.clipboard?.writeText(text).then(() => setCopied(label))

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
          <Button variant="secondary" isDisabled={sending} onPress={() => void sendToWhatsApp()}>
            {sending ? (
              <Spinner size="sm" aria-label="Enviando" />
            ) : (
              <MessageCircle size={16} aria-hidden />
            )}
            {sending ? 'Enviando…' : 'Enviar para o WhatsApp'}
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
          <ZoomImage
            src={piece.imageUrl!}
            alt={`${campaign.title}, ${formatOf(piece.format).label}`}
          />
        </div>
        <div className="mk-form">
          {banner ? (
            <div className="mk-banner-status">
              {facts.active ? <strong>{facts.active}</strong> : null}
              {facts.until ? <small>{facts.until}</small> : null}
              {canManage && !piece.archived ? (
                <BannerSwitch api={api} piece={piece} alone={alone} onChanged={onChanged} />
              ) : null}
            </div>
          ) : null}
          {whatsappEnabled && canManage && !banner && piece.creativeId && (
            <div>
              <Button variant="secondary" onPress={() => setPicking(!picking)}>
                Enviar para uma cliente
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
          {!banner && piece.creativeId ? (
            draft !== null ? (
              <>
                <TextAreaField
                  label="Legenda"
                  rows={6}
                  maxLength={2200}
                  value={draft}
                  onChange={setDraft}
                />
                <div className="mk-row">
                  <Button
                    size="sm"
                    isDisabled={busy}
                    onPress={() =>
                      void run(async () => {
                        await api.put(`marketing/ai/generations/${piece.id}/caption`, {
                          caption: draft,
                        })
                        setDraft(null)
                      }, 'Legenda salva.')
                    }
                  >
                    <Check size={14} aria-hidden /> Salvar legenda
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={rewriting}
                    onPress={() => void rewrite()}
                  >
                    <Wand size={14} aria-hidden /> {rewriting ? 'Escrevendo…' : 'Refazer com IA'}
                  </Button>
                  <Button size="sm" variant="ghost" onPress={() => setDraft(null)}>
                    Cancelar
                  </Button>
                </div>
              </>
            ) : (
              <>
                <span className="mk-label">Legenda</span>
                {caption ? <p className="mke-caption">{caption}</p> : null}
                <div className="mk-row">
                  {caption ? (
                    <Button size="sm" variant="secondary" onPress={() => copy('caption', caption)}>
                      <Copy size={14} aria-hidden />
                      {copied === 'caption' ? 'Copiada' : 'Copiar legenda'}
                    </Button>
                  ) : null}
                  {canManage ? (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        isDisabled={rewriting}
                        onPress={() => void rewrite()}
                      >
                        <Wand size={14} aria-hidden />
                        {rewriting ? 'Escrevendo…' : 'Refazer a legenda com IA'}
                      </Button>
                      <Button size="sm" variant="secondary" onPress={() => setDraft(caption)}>
                        <Pencil size={14} aria-hidden /> Editar legenda
                      </Button>
                    </>
                  ) : null}
                </div>
              </>
            )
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
        </div>
      </div>
    </QuickModal>
  )
}
