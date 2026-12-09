'use client'

import { Button } from '@heroui/react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ImagePlus,
  Play,
  Send,
  Trash2,
  Video,
  Wand,
  X,
} from 'lucide-react'
import { useState } from 'react'
import {
  DateInputField,
  TextAreaField,
  TextInputField,
  TimeInputField,
} from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { apiMessage, formatOf, type Campaign } from './marketing-engine-model'
import { saveMarketingMedia } from './marketing-identity'
import { Lightbox } from './marketing-lightbox'
import { addDays, channels, dayText, iso, type Attachment, type Post } from './marketing-model'
import { ChannelIcon } from './marketing-visuals'
import './marketing-engine.css'

type Step = 'media' | 'when' | 'caption'
const steps: Step[] = ['media', 'when', 'caption']
const stepMeta: Record<Step, { emoji: string; label: string }> = {
  media: { emoji: '🖼️', label: 'Fotos e vídeos' },
  when: { emoji: '📅', label: 'Quando e onde' },
  caption: { emoji: '✍️', label: 'Legenda e observações' },
}

const kinds = [
  { id: 'post', emoji: '🟪', label: 'Post' },
  { id: 'stories', emoji: '📱', label: 'Story' },
  { id: 'carousel', emoji: '🎠', label: 'Carrossel' },
  { id: 'reels', emoji: '🎬', label: 'Reels' },
  { id: 'status', emoji: '💬', label: 'Status' },
]
const times = [
  { id: '09:00', emoji: '🌅', label: 'Manhã' },
  { id: '12:00', emoji: '☀️', label: 'Almoço' },
  { id: '18:00', emoji: '🌇', label: 'Fim de tarde' },
  { id: '20:00', emoji: '🌙', label: 'Noite' },
]

const maxFiles = 10
const videoTypes = ['video/mp4', 'video/quicktime', 'video/webm']

/** Format that matches what was attached; the owner can still change it. */
function formatFor(files: Attachment[], current: string) {
  if (current === 'stories' || current === 'status') return current
  if (files.some((file) => file.kind === 'video')) return 'reels'
  return files.length > 1 ? 'carousel' : 'post'
}

/**
 * Planejar uma postagem em três passos: o que vai (fotos, carrossel, vídeo pronto ou artes da IA),
 * quando e onde, e a legenda com as observações da equipe. Salva no calendário; a publicação
 * continua sendo feita pela dona.
 */
export function PostEditor({
  api,
  initial,
  isNew,
  canManage,
  onClose,
  onCreateArt,
}: {
  api: ClinicApi
  initial: Post
  isNew: boolean
  canManage: boolean
  logoUrl?: string | null
  onClose: (changed?: boolean) => void
  /** Opens "Criar com IA" when there is no art to choose. */
  onCreateArt?: () => void
}) {
  const library = useClinicResource<{ campaigns: Campaign[] }>(api, 'marketing/ai/campaigns')
  const [post, setPost] = useState(initial)
  const [files, setFiles] = useState<Attachment[]>(initial.attachments ?? [])
  const [creativeId, setCreativeId] = useState<string | null>(initial.creativeId ?? null)
  const [step, setStep] = useState<Step>(isNew ? 'media' : 'caption')
  const [artsOpen, setArtsOpen] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const [uploading, setUploading] = useState('')
  const [saving, setSaving] = useState(false)
  const [writing, setWriting] = useState(false)
  const [options, setOptions] = useState<string[]>([])
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const set = (patch: Partial<Post>) => setPost((current) => ({ ...current, ...patch }))
  const today = iso(new Date())
  const position = steps.indexOf(step)
  const busy = saving || Boolean(uploading)

  const arts = (library.data?.campaigns ?? []).flatMap((campaign) =>
    campaign.pieces
      .filter((piece) => piece.thumbUrl && piece.imageUrl && !piece.archived)
      .map((piece) => ({ campaign, piece })),
  )

  function change(next: Attachment[]) {
    setFiles(next)
    set({ format: formatFor(next, post.format) })
    setError('')
  }

  function toggleArt(art: (typeof arts)[number]) {
    const id = art.piece.id
    if (files.some((file) => file.id === id)) {
      if (art.piece.creativeId === creativeId) setCreativeId(null)
      return change(files.filter((file) => file.id !== id))
    }
    if (files.length >= maxFiles) return setError(`Cabem até ${maxFiles} arquivos por postagem.`)
    if (!creativeId && art.piece.creativeId) setCreativeId(art.piece.creativeId)
    const caption = art.piece.caption || art.campaign.caption
    set({
      title: post.title.trim() ? post.title : art.campaign.title.slice(0, 120),
      caption: post.caption.trim() ? post.caption : caption.slice(0, 2200),
    })
    change([...files, { kind: 'art', id, thumbUrl: art.piece.thumbUrl, url: art.piece.imageUrl! }])
  }

  async function addFiles(list: FileList | null) {
    const picked = [...(list ?? [])].slice(0, maxFiles - files.length)
    if (!picked.length) return
    let next = files
    setError('')
    try {
      for (const [index, file] of picked.entries()) {
        const label = picked.length > 1 ? ` ${index + 1} de ${picked.length}` : ''
        if (videoTypes.includes(file.type)) {
          if (file.size > 100_000_000) throw new Error('O vídeo deve ter no máximo 100 MB.')
          setUploading(`Enviando vídeo${label}…`)
          const video = await api.uploadVideo(file, (done) =>
            setUploading(`Enviando vídeo${label}: ${Math.round(done * 100)}%`),
          )
          next = [...next, { kind: 'video', id: video.id, thumbUrl: null, url: video.url }]
        } else {
          setUploading(`Enviando foto${label}…`)
          const url = URL.createObjectURL(file)
          const saved = await saveMarketingMedia(api, file, file.name.slice(0, 80))
          next = [...next, { kind: 'photo', id: saved.id, thumbUrl: url, url }]
        }
        change(next)
      }
    } catch (failure) {
      setError(
        failure instanceof ClinicApiError
          ? 'Não foi possível enviar o arquivo. Tente de novo.'
          : failure instanceof Error
            ? failure.message
            : 'Não foi possível enviar o arquivo.',
      )
    } finally {
      setUploading('')
    }
  }

  function moveLeft(index: number) {
    const next = [...files]
    ;[next[index - 1], next[index]] = [next[index]!, next[index - 1]!]
    change(next)
  }

  async function writeCaption() {
    const about = [post.title, post.notes, post.caption].filter((text) => text?.trim()).join('. ')
    if (!about) return setError('Diga em “Sobre o que é” o assunto, para a IA escrever.')
    setWriting(true)
    setError('')
    try {
      const result = await api.post<{ captions: string[]; hashtags: string[] }>(
        'marketing/ai/captions',
        {
          objective: 'free',
          instructions: `Legenda para uma postagem nas redes sociais sobre: ${about}`.slice(0, 600),
        },
      )
      const tags = result.hashtags.join(' ')
      const captions = result.captions.map((text) =>
        [text, tags].filter(Boolean).join('\n\n').slice(0, 2200),
      )
      if (!captions.length) throw new Error('empty')
      setOptions(captions)
      set({ caption: captions[0]! })
    } catch (failure) {
      setError(
        failure instanceof ClinicApiError
          ? apiMessage(failure.message)
          : 'A IA não conseguiu escrever agora. Tente de novo.',
      )
    } finally {
      setWriting(false)
    }
  }

  async function save() {
    if (!post.title.trim()) {
      setStep('caption')
      return setError('Dê um nome para a postagem.')
    }
    setSaving(true)
    setError('')
    try {
      await api.put(`marketing/posts/${post.id}`, {
        title: post.title.trim(),
        caption: post.caption,
        scheduledOn: post.scheduledOn || null,
        scheduledTime: post.scheduledOn && post.scheduledTime ? post.scheduledTime : null,
        channels: post.channels,
        format: post.format,
        status: post.scheduledOn ? (post.status === 'idea' ? 'planned' : post.status) : 'idea',
        mediaItemId: post.mediaItemId,
        notes: post.notes ?? '',
        attachments: files.map(({ kind, id }) => ({ kind, id })),
        ...(creativeId && creativeId !== initial.creativeId ? { creativeId } : {}),
      })
      onClose(true)
    } catch {
      setError('Não foi possível salvar. Tente de novo.')
      setSaving(false)
    }
  }

  async function remove() {
    setSaving(true)
    try {
      await api.post(`marketing/posts/${post.id}/remove`, {})
      onClose(true)
    } catch {
      setError('Não foi possível remover.')
      setSaving(false)
    }
  }

  const quickDays = [
    { id: today, label: 'Hoje' },
    { id: addDays(today, 1), label: 'Amanhã' },
    ...[2, 3, 4, 5].map((n) => {
      const id = addDays(today, n)
      return { id, label: dayText(id, { weekday: 'short', day: 'numeric' }).replace('.', '') }
    }),
  ]

  const preview = (
    <ul className="mkp-files">
      {files.map((file, index) => (
        <li key={file.id}>
          <button
            type="button"
            className="mkp-file"
            aria-label={`Ampliar arquivo ${index + 1}`}
            onClick={() => setViewing(index)}
          >
            {file.kind === 'video' ? (
              <>
                <video src={`${file.url}#t=0.1`} preload="metadata" muted playsInline />
                <Play size={22} aria-hidden />
              </>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={file.thumbUrl ?? file.url} alt="" />
            )}
            {files.length > 1 ? <em>{index + 1}</em> : null}
          </button>
          {canManage ? (
            <span className="mkp-file-tools">
              <button
                type="button"
                aria-label="Mover para antes"
                disabled={index === 0}
                onClick={() => moveLeft(index)}
              >
                <ArrowLeft size={14} aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Tirar da postagem"
                onClick={() => {
                  setCreativeId(null)
                  change(files.filter((item) => item.id !== file.id))
                }}
              >
                <X size={14} aria-hidden />
              </button>
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  )

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && !busy && onClose()}
      size="lg"
      className="mk-modal mke-modal mka"
      title={isNew ? 'Planejar postagem' : initial.title}
      subtitle={
        <span className="mka-progress" aria-label={`Etapa ${position + 1} de ${steps.length}`}>
          {steps.map((item, index) => (
            <i
              key={item}
              data-done={index < position || undefined}
              data-now={index === position || undefined}
            />
          ))}
          <span>
            {stepMeta[step].emoji} {stepMeta[step].label}
          </span>
        </span>
      }
      footer={
        canManage ? (
          <>
            {position > 0 ? (
              <Button
                variant="ghost"
                className="qm-foot-start"
                onPress={() => setStep(steps[position - 1]!)}
              >
                <ChevronLeft size={17} aria-hidden /> Voltar
              </Button>
            ) : !isNew ? (
              <Button
                variant="ghost"
                className="qm-foot-start"
                isDisabled={busy}
                onPress={() => void remove()}
              >
                <Trash2 size={15} aria-hidden /> Remover
              </Button>
            ) : (
              <Button variant="secondary" onPress={() => onClose()}>
                Cancelar
              </Button>
            )}
            {step !== 'caption' ? (
              <Button variant="secondary" onPress={() => setStep(steps[position + 1]!)}>
                Continuar <ChevronRight size={17} aria-hidden />
              </Button>
            ) : null}
            {step === 'caption' || !isNew ? (
              <Button isDisabled={busy} onPress={() => void save()}>
                <Check size={16} aria-hidden /> {saving ? 'Salvando…' : 'Salvar no calendário'}
              </Button>
            ) : null}
          </>
        ) : (
          <Button variant="secondary" onPress={() => onClose()}>
            Fechar
          </Button>
        )
      }
    >
      <div className="mka-step" key={step}>
        {step === 'media' ? (
          <>
            {canManage ? (
              <div className="mkp-upload">
                <label className={uploading ? 'is-off' : undefined}>
                  <ImagePlus size={22} aria-hidden />
                  <strong>Enviar fotos</strong>
                  <small>Uma ou várias (carrossel)</small>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    disabled={Boolean(uploading)}
                    onChange={(event) => {
                      void addFiles(event.target.files)
                      event.target.value = ''
                    }}
                  />
                </label>
                <label className={uploading ? 'is-off' : undefined}>
                  <Video size={22} aria-hidden />
                  <strong>Enviar vídeo pronto</strong>
                  <small>MP4, MOV ou WebM até 100 MB</small>
                  <input
                    type="file"
                    accept={videoTypes.join(',')}
                    disabled={Boolean(uploading)}
                    onChange={(event) => {
                      void addFiles(event.target.files)
                      event.target.value = ''
                    }}
                  />
                </label>
              </div>
            ) : null}
            {uploading ? (
              <p className="mk-notice" role="status">
                {uploading}
              </p>
            ) : null}
            {files.length ? (
              preview
            ) : (
              <small className="mk-muted">
                Nada anexado ainda. Também dá para planejar só com o texto.
              </small>
            )}
            <div className="mkp-accordion">
              <button
                type="button"
                aria-expanded={artsOpen}
                onClick={() => setArtsOpen((value) => !value)}
              >
                <Wand size={16} aria-hidden />
                <strong>Artes prontas feitas por IA</strong>
                <em>{arts.length}</em>
                <ChevronDown size={16} aria-hidden />
              </button>
              {artsOpen ? (
                <>
                  <div className="mka-photos" role="group" aria-label="Artes prontas">
                    {arts.map((art) => {
                      const on = files.some((file) => file.id === art.piece.id)
                      return (
                        <button
                          key={art.piece.id}
                          type="button"
                          aria-pressed={on}
                          aria-label={`${art.campaign.title}, ${formatOf(art.piece.format).label}`}
                          onClick={() => toggleArt(art)}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={art.piece.thumbUrl!} alt="" loading="lazy" />
                          {on ? <Check size={18} className="mka-photo-on" aria-hidden /> : null}
                        </button>
                      )
                    })}
                  </div>
                  {!arts.length && library.data ? (
                    <small className="mk-muted">Ainda não há artes prontas.</small>
                  ) : null}
                  {onCreateArt ? (
                    <Button size="sm" variant="secondary" onPress={onCreateArt}>
                      <Wand size={15} aria-hidden /> Criar uma arte com IA
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          </>
        ) : null}

        {step === 'when' ? (
          <>
            <span className="mk-label">📅 Que dia?</span>
            <div className="mka-options is-formats" role="radiogroup" aria-label="Dia">
              {quickDays.map((day) => (
                <button
                  key={day.id}
                  type="button"
                  role="radio"
                  aria-checked={post.scheduledOn === day.id}
                  onClick={() =>
                    set({ scheduledOn: day.id, scheduledTime: post.scheduledTime ?? '18:00' })
                  }
                >
                  {day.label}
                </button>
              ))}
            </div>
            <div className="mk-when">
              <DateInputField
                label="Outra data"
                min={today}
                value={post.scheduledOn ?? ''}
                onChange={(scheduledOn) => set({ scheduledOn: scheduledOn || null })}
              />
              {post.scheduledOn ? (
                <TimeInputField
                  label="Horário"
                  value={post.scheduledTime ?? '18:00'}
                  onChange={(scheduledTime) => set({ scheduledTime })}
                />
              ) : null}
            </div>
            {post.scheduledOn ? (
              <div className="mka-options is-formats" role="radiogroup" aria-label="Horário">
                {times.map((time) => (
                  <button
                    key={time.id}
                    type="button"
                    role="radio"
                    aria-checked={post.scheduledTime === time.id}
                    onClick={() => set({ scheduledTime: time.id })}
                  >
                    <span aria-hidden>{time.emoji}</span> {time.label}
                  </button>
                ))}
              </div>
            ) : (
              <small className="mk-muted">Sem data, fica guardada nas ideias do calendário.</small>
            )}
            <span className="mk-label">📣 Onde vai postar?</span>
            <div className="mka-options is-formats" role="group" aria-label="Onde vai postar">
              {channels.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={post.channels.includes(item.id)}
                  onClick={() =>
                    set({
                      channels: post.channels.includes(item.id)
                        ? post.channels.filter((entry) => entry !== item.id)
                        : [...post.channels, item.id],
                    })
                  }
                >
                  <ChannelIcon id={item.id} size={17} /> {item.label}
                </button>
              ))}
            </div>
            <span className="mk-label">🧩 Formato</span>
            <div className="mka-options is-formats" role="radiogroup" aria-label="Formato">
              {kinds.map((kind) => (
                <button
                  key={kind.id}
                  type="button"
                  role="radio"
                  aria-checked={post.format === kind.id}
                  onClick={() => set({ format: kind.id })}
                >
                  <span aria-hidden>{kind.emoji}</span> {kind.label}
                </button>
              ))}
            </div>
          </>
        ) : null}

        {step === 'caption' ? (
          <div className="mk-form">
            {files.length ? (
              preview
            ) : post.mediaUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={post.mediaUrl} alt="Arte da postagem" className="mkp-preview" />
            ) : null}
            <TextInputField
              label="Sobre o que é"
              maxLength={120}
              placeholder="Ex.: Limpeza de pele de sexta"
              value={post.title}
              onChange={(title) => set({ title })}
            />
            <TextAreaField
              label="Legenda"
              rows={6}
              maxLength={2200}
              placeholder="Escreva a legenda que vai junto da postagem."
              value={post.caption}
              onChange={(caption) => set({ caption })}
            />
            <div className="mk-row">
              {canManage ? (
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={writing}
                  onPress={() => void writeCaption()}
                >
                  <Wand size={14} aria-hidden />
                  {writing
                    ? 'Escrevendo…'
                    : post.caption.trim()
                      ? 'Refazer com IA'
                      : 'Escrever com IA'}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                isDisabled={!post.caption.trim()}
                onPress={() =>
                  void navigator.clipboard?.writeText(post.caption).then(() => {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                  })
                }
              >
                {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{' '}
                {copied ? 'Copiada!' : 'Copiar legenda'}
              </Button>
              {post.caption.trim() ? (
                <a
                  className="biz-whatsapp"
                  href={`https://wa.me/?text=${encodeURIComponent(post.caption)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Send size={14} aria-hidden /> WhatsApp
                </a>
              ) : null}
            </div>
            {options.length > 1 ? (
              <div className="mk-chips" role="radiogroup" aria-label="Opções da IA">
                {options.map((text, index) => (
                  <button
                    key={index}
                    type="button"
                    role="radio"
                    aria-checked={post.caption === text}
                    onClick={() => set({ caption: text })}
                  >
                    Opção {index + 1}
                  </button>
                ))}
              </div>
            ) : null}
            <TextAreaField
              label="Observações da equipe (não vão na publicação)"
              rows={2}
              maxLength={1000}
              placeholder="Ex.: gravar na quinta, marcar a cliente, usar música calma."
              value={post.notes ?? ''}
              onChange={(notes) => set({ notes })}
            />
            {post.scheduledOn ? (
              <div className="mka-options is-formats" role="radiogroup" aria-label="Situação">
                {[
                  { id: 'planned', label: '🗓️ Agendado' },
                  { id: 'published', label: '✅ Já publiquei' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={(post.status === 'idea' ? 'planned' : post.status) === item.id}
                    onClick={() => set({ status: item.id })}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p className="apt-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {viewing !== null && files[viewing] ? (
        <Lightbox
          start={viewing}
          items={files.map((file, index) => ({
            url: file.url,
            label: `${post.title || 'Postagem'} · ${index + 1}`,
            video: file.kind === 'video',
          }))}
          onClose={() => setViewing(null)}
        />
      ) : null}
    </QuickModal>
  )
}
