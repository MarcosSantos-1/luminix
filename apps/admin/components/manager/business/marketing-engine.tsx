'use client'

import { Button } from '@heroui/react'
import {
  CalendarHeart,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Layers,
  MessageCircle,
  Pencil,
  RectangleHorizontal,
  ThumbsDown,
  ThumbsUp,
  Type,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { TextInputField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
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
  type Piece,
} from './marketing-engine-model'
import { dayText, upcomingDates } from './marketing-model'
import { Chips, Panel } from './marketing-visuals'
import './marketing-engine.css'

type Open = (kind: AiKind, prefill?: AiPrefill) => void

/** Estúdio IA: atalhos, sugestões e o histórico de campanhas com as peças geradas. */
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
  const signals = useWorkspaceSignals()
  const campaigns = list.data?.campaigns ?? []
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

  if (list.error && !list.data) return <LoadError message={list.error} onRetry={list.reload} />
  if (!list.data) return <SettingsSkeleton cards={2} />
  const canManage = list.data.canManage
  const services = info.data?.services ?? []
  const dates = upcomingDates(today, clinicName, services[0]?.name ?? 'um cuidado').slice(0, 3)
  const promotion = info.data?.promotions[0]
  const campaign = campaigns.find((item) => item.id === open?.campaign)
  const piece = campaign?.pieces.find((item) => item.id === open?.piece)

  const starts = [
    { icon: ImageIcon, label: 'Criar uma arte', run: () => onCreate('art') },
    { icon: Layers, label: 'Campanha completa', run: () => onCreate('campaign') },
    {
      icon: RectangleHorizontal,
      label: 'Banner do app',
      run: () => onCreate('art', { formats: ['banner'] }),
    },
    { icon: Type, label: 'Legendas', run: () => onCreate('text') },
    { icon: MessageCircle, label: 'Texto de WhatsApp', run: () => onCreate('text') },
  ]

  return (
    <div className="mke">
      {canManage ? (
        <div className="mke-starts">
          {starts.map(({ icon: Icon, label, run }) => (
            <button key={label} type="button" onClick={run}>
              <span>
                <Icon size={20} aria-hidden />
              </span>
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {canManage ? (
        <Panel title="Sugestões de campanha" hint="Datas que vêm aí e o que já está cadastrado.">
          <div className="mke-ideas">
            {promotion ? (
              <button
                type="button"
                onClick={() =>
                  onCreate('campaign', {
                    objective: 'promotion',
                    serviceId: promotion.serviceIds[0],
                    promotionId: promotion.id,
                  })
                }
              >
                <strong>{promotion.name}</strong>
                <small>Promoção no ar</small>
              </button>
            ) : null}
            {dates.map((idea) => (
              <button
                key={idea.title}
                type="button"
                onClick={() =>
                  onCreate('campaign', {
                    objective: 'seasonal',
                    occasion: idea.title.slice(0, 80),
                    instructions: idea.caption.slice(0, 600),
                  })
                }
              >
                <strong>{idea.title}</strong>
                <small>
                  <CalendarHeart size={13} aria-hidden />{' '}
                  {idea.date ? dayText(idea.date, { day: '2-digit', month: 'long' }) : 'Em breve'}
                </small>
              </button>
            ))}
            {services.slice(0, 2).map((service) => (
              <button
                key={service.id}
                type="button"
                onClick={() => onCreate('art', { objective: 'service', serviceId: service.id })}
              >
                <strong>{service.name}</strong>
                <small>Divulgar este serviço</small>
              </button>
            ))}
          </div>
        </Panel>
      ) : null}

      {campaigns.length ? (
        campaigns.map((item) => {
          const missing = formatOptions.filter(
            (format) => !item.pieces.some((p) => p.format === format.id && p.status !== 'failed'),
          )
          return (
            <Panel
              key={item.id}
              title={item.title}
              hint={`${dayText(item.createdAt.slice(0, 10), { day: '2-digit', month: 'long' })}${item.idea ? ` · ${item.idea}` : ''}`}
            >
              <div className="mke-pieces">
                {item.pieces.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="mke-piece"
                    disabled={!p.imageUrl}
                    onClick={() => setOpen({ campaign: item.id, piece: p.id })}
                  >
                    <span className="mke-frame" style={{ aspectRatio: formatOf(p.format).ratio }}>
                      {p.thumbUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.thumbUrl} alt={`${item.title}, ${formatOf(p.format).label}`} />
                      ) : (
                        <span className={pending(p.status) ? 'mke-wait' : 'mke-fail'}>
                          {p.status === 'failed'
                            ? (errorText[p.errorCode ?? ''] ?? statusText.failed)
                            : statusText[p.status]}
                        </span>
                      )}
                    </span>
                    <strong>{formatOf(p.format).label}</strong>
                    <small data-state={p.status}>
                      {p.appBanner === 'approved'
                        ? 'No app'
                        : p.appBanner === 'pending' && !pending(p.status) && p.status !== 'failed'
                          ? 'Aguardando aprovação'
                          : p.approval === 'approved'
                            ? 'Aprovada'
                            : statusText[p.status]}
                    </small>
                  </button>
                ))}
              </div>
              {canManage &&
              info.data?.enabled &&
              missing.length &&
              item.pieces.some((p) => p.imageUrl) ? (
                <div className="mk-row">
                  <small className="mk-muted">Gerar também:</small>
                  {missing.map((format) => (
                    <Button
                      key={format.id}
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        void api
                          .post(`marketing/ai/campaigns/${item.id}/materials`, {
                            formats: [format.id],
                          })
                          .then(list.reload)
                          .catch((reason) =>
                            showToast(
                              apiMessage(reason instanceof ClinicApiError ? reason.message : ''),
                              'error',
                            ),
                          )
                      }
                    >
                      {format.label}
                    </Button>
                  ))}
                </div>
              ) : null}
            </Panel>
          )
        })
      ) : (
        <p className="mk-muted">Suas campanhas criadas com IA aparecem aqui.</p>
      )}

      {campaign && piece ? (
        <PieceModal
          key={`${piece.id}-${piece.version}-${piece.appBanner}`}
          api={api}
          campaign={campaign}
          piece={piece}
          canManage={canManage}
          onClose={() => setOpen(undefined)}
          onChanged={list.reload}
        />
      ) : null}
    </div>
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
  api,
  campaign,
  piece,
  canManage,
  onClose,
  onChanged,
}: {
  api: ClinicApi
  campaign: Campaign
  piece: Piece
  canManage: boolean
  onClose: () => void
  onChanged: () => void
}) {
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
      <div className="mke-view">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={piece.imageUrl!} alt={`${campaign.title}, ${formatOf(piece.format).label}`} />
        </div>
        <div className="mk-form">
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
