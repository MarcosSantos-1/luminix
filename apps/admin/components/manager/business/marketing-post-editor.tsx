'use client'

import { Button } from '@heroui/react'
import { Check, ChevronLeft, ChevronRight, Copy, Send, Trash2, Wand } from 'lucide-react'
import { useState } from 'react'
import {
  DateInputField,
  TextAreaField,
  TextInputField,
  TimeInputField,
} from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { formatOf, type Campaign } from './marketing-engine-model'
import { addDays, channels, dayText, iso, type Post } from './marketing-model'
import { ChannelIcon } from './marketing-visuals'
import './marketing-engine.css'

type Step = 'art' | 'when' | 'caption'
const steps: Step[] = ['art', 'when', 'caption']
const stepMeta: Record<Step, { emoji: string; label: string }> = {
  art: { emoji: '🖼️', label: 'Arte' },
  when: { emoji: '📅', label: 'Quando e onde' },
  caption: { emoji: '✍️', label: 'Legenda' },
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

type Art = { creativeId: string; url: string; title: string; caption: string; format: string }

/**
 * Nova postagem em três passos curtos: a arte (das artes criadas com IA), quando e onde, e a
 * legenda (já vem da arte). Salva no calendário; a publicação ainda é feita pela dona.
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
  const [creativeId, setCreativeId] = useState<string | null>(initial.creativeId ?? null)
  const [step, setStep] = useState<Step>(isNew ? 'art' : 'caption')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const set = (patch: Partial<Post>) => setPost((current) => ({ ...current, ...patch }))
  const today = iso(new Date())
  const position = steps.indexOf(step)

  const arts: Art[] = (library.data?.campaigns ?? []).flatMap((campaign) =>
    campaign.pieces
      .filter((piece) => piece.creativeId && piece.thumbUrl)
      .map((piece) => ({
        creativeId: piece.creativeId!,
        url: piece.thumbUrl!,
        title: campaign.title,
        caption: piece.caption || campaign.caption,
        format: piece.format,
      })),
  )
  const chosen = arts.find((art) => art.creativeId === creativeId)
  const preview = chosen?.url ?? post.mediaUrl ?? null

  function pick(art: Art | null) {
    setCreativeId(art?.creativeId ?? null)
    if (art) {
      set({
        title: post.title.trim() ? post.title : art.title.slice(0, 120),
        caption: post.caption.trim() ? post.caption : art.caption.slice(0, 2200),
        format: art.format === 'story' ? 'stories' : post.format,
      })
    }
    setStep('when')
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

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      className="mk-modal mke-modal mka"
      title={isNew ? 'Nova postagem' : initial.title}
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
                isDisabled={saving}
                onPress={() => void remove()}
              >
                <Trash2 size={15} aria-hidden /> Remover
              </Button>
            ) : (
              <Button variant="secondary" onPress={() => onClose()}>
                Cancelar
              </Button>
            )}
            {step === 'caption' ? (
              <Button isDisabled={saving} onPress={() => void save()}>
                <Check size={16} aria-hidden /> {saving ? 'Salvando…' : 'Salvar no calendário'}
              </Button>
            ) : (
              <Button onPress={() => setStep(steps[position + 1]!)}>
                Continuar <ChevronRight size={17} aria-hidden />
              </Button>
            )}
          </>
        ) : (
          <Button variant="secondary" onPress={() => onClose()}>
            Fechar
          </Button>
        )
      }
    >
      <div className="mka-step" key={step}>
        {step === 'art' ? (
          <>
            <div className="mka-photos mkp-arts" role="radiogroup" aria-label="Arte da postagem">
              <button
                type="button"
                role="radio"
                aria-checked={!creativeId && !post.mediaUrl}
                className="mkp-none"
                onClick={() => pick(null)}
              >
                <span aria-hidden>📝</span>
                Só texto
              </button>
              {onCreateArt ? (
                <button type="button" className="mkp-none is-ai" onClick={onCreateArt}>
                  <Wand size={22} aria-hidden />
                  Criar com IA
                </button>
              ) : null}
              {arts.map((art) => (
                <button
                  key={art.creativeId}
                  type="button"
                  role="radio"
                  aria-checked={creativeId === art.creativeId}
                  aria-label={`${art.title}, ${formatOf(art.format).label}`}
                  onClick={() => pick(art)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={art.url} alt="" loading="lazy" />
                  {creativeId === art.creativeId ? (
                    <Check size={18} className="mka-photo-on" aria-hidden />
                  ) : null}
                </button>
              ))}
            </div>
            {!arts.length && library.data ? (
              <small className="mk-muted">
                Ainda não há artes prontas. Crie uma com IA ou poste só com texto.
              </small>
            ) : null}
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
          <div className="mkp-caption">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Arte da postagem" className="mkp-preview" />
            ) : null}
            <div className="mk-form">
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
                placeholder="Escreva a legenda que vai junto da arte."
                value={post.caption}
                onChange={(caption) => set({ caption })}
              />
              <div className="mk-row">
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
          </div>
        ) : null}

        {error ? (
          <p className="apt-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </QuickModal>
  )
}
