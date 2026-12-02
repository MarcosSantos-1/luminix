'use client'

import { Button } from '@heroui/react'
import { Check, Copy, Layers, Plus, Search, Sparkles, Trash2, UserRound } from 'lucide-react'
import { useMemo, useState } from 'react'
import { TextAreaField, TextInputField } from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsCard, SettingsSkeleton } from '../settings/settings-kit'
import { TagInput, VariablesEditor } from './marketing-kit'
import { MarketingArtAction } from './marketing-art-action'
import { readMarketingArt } from './marketing-art'

export type Creative = {
  id: string
  title: string
  kind: string
  source: string
  status: string
  caption: string
  hashtags: string[]
  prompt: string
  notes: string
  variables: Record<string, string>
  mediaItemId: string | null
  postId: string | null
  createdAt: string | null
  updatedAt: string | null
  mediaUrl?: string | null
  downloadUrl?: string | null
}

const kinds = [
  { id: 'image', label: 'Arte', emoji: '🖼️' },
  { id: 'carousel', label: 'Carrossel', emoji: '🗂️' },
  { id: 'video', label: 'Vídeo', emoji: '🎬' },
  { id: 'story', label: 'Story', emoji: '⏱️' },
  { id: 'text', label: 'Só texto', emoji: '✍️' },
]
const statuses = [
  { id: 'draft', label: 'Rascunho' },
  { id: 'approved', label: 'Aprovado' },
  { id: 'published', label: 'Publicado' },
  { id: 'archived', label: 'Arquivado' },
]
const kindOf = (id: string) => kinds.find((item) => item.id === id) ?? kinds[0]
const statusOf = (id: string) => statuses.find((item) => item.id === id) ?? statuses[0]

/**
 * Criativos: a biblioteca de peças do espaço. Cada uma guarda a arte, a legenda, as hashtags, o
 * prompt usado para criar a arte, as variáveis da geração e notas. Hoje a equipe cria e organiza;
 * quando a IA chegar, o que ela gerar entra aqui marcado como "IA" para aprovar.
 */
export function MarketingCreatives({
  api,
  onCompose,
  logoUrl,
}: {
  api: ClinicApi
  onCompose?: () => void
  logoUrl?: string | null
}) {
  const resource = useClinicResource<{ creatives: Creative[]; canManage: boolean }>(
    api,
    'marketing/creatives',
  )
  const [status, setStatus] = useState<'active' | string>('active')
  const [source, setSource] = useState<'all' | 'manual' | 'ai'>('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Creative | null>(null)
  const list = useMemo(() => resource.data?.creatives ?? [], [resource.data])
  const canManage = resource.data?.canManage !== false
  const shown = useMemo(() => {
    const text = query.trim().toLocaleLowerCase('pt-BR')
    return list.filter(
      (item) =>
        (status === 'active' ? item.status !== 'archived' : item.status === status) &&
        (source === 'all' || item.source === source) &&
        (!text ||
          [item.title, item.caption, item.prompt, ...item.hashtags]
            .join(' ')
            .toLocaleLowerCase('pt-BR')
            .includes(text)),
    )
  }, [list, status, source, query])

  if (resource.error && !resource.data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (!resource.data) return <SettingsSkeleton cards={1} />

  const blank = (): Creative => ({
    id: crypto.randomUUID(),
    title: '',
    kind: 'image',
    source: 'manual',
    status: 'draft',
    caption: '',
    hashtags: [],
    prompt: '',
    notes: '',
    variables: {},
    mediaItemId: null,
    postId: null,
    createdAt: null,
    updatedAt: null,
  })
  const count = (id: string) =>
    list.filter((item) => (id === 'active' ? item.status !== 'archived' : item.status === id))
      .length

  return (
    <>
      <SettingsCard
        icon={<Layers size={20} />}
        title="Criativos"
        description="Artes, legendas, hashtags e prompts guardados em um só lugar, prontos para reaproveitar."
        badge={
          canManage ? (
            <div className="mk-plan-buttons">
              {onCompose ? (
                <Button size="sm" onPress={onCompose}>
                  Montar antes e depois
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" onPress={() => setEditing(blank())}>
                <Plus size={15} aria-hidden /> Novo criativo
              </Button>
            </div>
          ) : null
        }
      >
        <div className="mk-filters">
          <label className="mk-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              placeholder="Buscar por título, legenda ou hashtag"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="mk-pills is-scroll" role="radiogroup" aria-label="Situação">
            {[{ id: 'active', label: 'Em uso' }, ...statuses].map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={status === item.id}
                onClick={() => setStatus(item.id)}
              >
                {item.label} <em>{count(item.id)}</em>
              </button>
            ))}
          </div>
          <div className="mk-pills is-scroll" role="radiogroup" aria-label="Quem criou">
            {(
              [
                ['all', 'Todos'],
                ['manual', 'Feitos por você'],
                ['ai', 'Gerados pela IA'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={source === id}
                onClick={() => setSource(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {shown.length ? (
          <ul className="mk-creatives">
            {shown.map((item) => {
              const art = readMarketingArt(item.variables)
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => setEditing(item)}>
                    <span className="mk-creative-art" data-kind={item.kind}>
                      {item.mediaUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- signed private URL
                        <img src={item.mediaUrl} alt="" loading="lazy" decoding="async" />
                      ) : art ? (
                        <span
                          className="mk-art-tile"
                          style={{ borderColor: art.color }}
                          aria-hidden
                        >
                          {art.title}
                        </span>
                      ) : (
                        <span aria-hidden>{kindOf(item.kind).emoji}</span>
                      )}
                      <i className="mk-creative-source" data-source={item.source}>
                        {item.source === 'ai' ? (
                          <>
                            <Sparkles size={11} aria-hidden /> IA
                          </>
                        ) : (
                          <>
                            <UserRound size={11} aria-hidden /> Você
                          </>
                        )}
                      </i>
                    </span>
                    <span className="mk-creative-copy">
                      <strong>{item.title}</strong>
                      <small>{item.caption || item.prompt || 'Sem legenda ainda'}</small>
                      <span className="mk-creative-meta">
                        <i data-status={item.status}>{statusOf(item.status).label}</i>
                        {kindOf(item.kind).label}
                        {item.hashtags.length ? ` · ${item.hashtags.length} hashtags` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="mk-empty">
            <span aria-hidden>🎨</span>
            <strong>{list.length ? 'Nada com esse filtro.' : 'Sua biblioteca está vazia.'}</strong>
            <small>
              Guarde aqui as artes e legendas que funcionam. Quando a IA chegar, o que ela criar
              aparece aqui para você aprovar.
            </small>
            {canManage && !list.length ? (
              <Button size="sm" onPress={() => setEditing(blank())}>
                <Plus size={15} aria-hidden /> Criar o primeiro
              </Button>
            ) : null}
          </div>
        )}
      </SettingsCard>

      {editing ? (
        <CreativeEditor
          key={editing.id}
          api={api}
          initial={editing}
          isNew={!list.some((item) => item.id === editing.id)}
          canManage={canManage}
          logoUrl={logoUrl}
          onClose={(changed) => {
            setEditing(null)
            if (changed) resource.reload()
          }}
        />
      ) : null}
    </>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size="sm"
      variant="secondary"
      isDisabled={!text.trim()}
      onPress={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        })
      }
    >
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{' '}
      {copied ? 'Copiado!' : label}
    </Button>
  )
}

function CreativeEditor({
  api,
  initial,
  isNew,
  canManage,
  logoUrl,
  onClose,
}: {
  api: ClinicApi
  initial: Creative
  isNew: boolean
  canManage: boolean
  logoUrl?: string | null
  onClose: (changed?: boolean) => void
}) {
  const [item, setItem] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: Partial<Creative>) => setItem((current) => ({ ...current, ...patch }))
  const locked = !canManage
  const captionWithTags = [item.caption.trim(), item.hashtags.join(' ')]
    .filter(Boolean)
    .join('\n\n')

  async function save() {
    if (!item.title.trim()) return setError('Dê um nome para o criativo.')
    setSaving(true)
    setError('')
    try {
      await api.put(`marketing/creatives/${item.id}`, {
        title: item.title.trim(),
        kind: item.kind,
        source: item.source === 'ai' ? 'ai' : 'manual',
        status: item.status,
        caption: item.caption,
        hashtags: item.hashtags,
        prompt: item.prompt,
        notes: item.notes,
        variables: item.variables,
        mediaItemId: item.mediaItemId,
        postId: item.postId,
      })
      onClose(true)
    } catch {
      setError('Não foi possível salvar. Confira os campos e tente de novo.')
      setSaving(false)
    }
  }

  async function remove() {
    setSaving(true)
    try {
      await api.post(`marketing/creatives/${item.id}/remove`, {})
      onClose(true)
    } catch {
      setError('Não foi possível remover.')
      setSaving(false)
    }
  }

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      className="mk-editor"
      title={isNew ? '🎨 Novo criativo' : `🎨 ${initial.title}`}
      subtitle={
        item.source === 'ai'
          ? 'Gerado pela IA. Revise e aprove antes de publicar.'
          : 'Feito por você. Guarde o que funciona para reaproveitar.'
      }
      footer={
        canManage ? (
          <>
            {!isNew ? (
              <Button
                variant="ghost"
                className="qm-foot-start"
                isDisabled={saving}
                onPress={() => void remove()}
              >
                <Trash2 size={15} aria-hidden /> Remover
              </Button>
            ) : null}
            <Button variant="secondary" onPress={() => onClose()}>
              Cancelar
            </Button>
            <Button isDisabled={saving} onPress={() => void save()}>
              <Check size={16} aria-hidden /> {saving ? 'Salvando…' : 'Salvar'}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onPress={() => onClose()}>
            Fechar
          </Button>
        )
      }
    >
      <div className="mk-form">
        {item.mediaUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed private URL
          <img className="mk-editor-art" src={item.mediaUrl} alt="" />
        ) : null}
        <MarketingArtAction
          title={item.title}
          variables={item.variables}
          url={item.downloadUrl ?? item.mediaUrl}
          logoUrl={logoUrl}
        />
        <TextInputField
          label="Nome"
          maxLength={120}
          placeholder="Ex.: Arte da promoção de terça"
          value={item.title}
          onChange={(title) => set({ title })}
        />
        <span className="mk-label">Tipo</span>
        <div className="mk-pills" role="radiogroup" aria-label="Tipo">
          {kinds.map((kind) => (
            <button
              key={kind.id}
              type="button"
              role="radio"
              aria-checked={item.kind === kind.id}
              disabled={locked}
              onClick={() => set({ kind: kind.id })}
            >
              <span aria-hidden>{kind.emoji}</span> {kind.label}
            </button>
          ))}
        </div>
        <span className="mk-label">Situação</span>
        <div className="mk-pills" role="radiogroup" aria-label="Situação">
          {statuses.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={item.status === entry.id}
              disabled={locked}
              onClick={() => set({ status: entry.id })}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <details className="mk-section" open>
          <summary>Legenda e hashtags</summary>
          <TextAreaField
            label="Legenda"
            rows={5}
            maxLength={2200}
            placeholder="O texto que vai com a arte ✨"
            value={item.caption}
            onChange={(caption) => set({ caption })}
          />
          <TagInput
            label="Hashtags"
            prefix="#"
            placeholder="#limpezadepele"
            value={item.hashtags}
            disabled={locked}
            onChange={(hashtags) => set({ hashtags })}
          />
          <div className="mk-caption-tools">
            <CopyButton text={captionWithTags} label="Copiar legenda + hashtags" />
            <small>{item.caption.length}/2200</small>
          </div>
        </details>

        <details className="mk-section" open={Boolean(item.prompt || item.source === 'ai')}>
          <summary>Prompt da arte</summary>
          <TextAreaField
            label="Como a arte deve ser"
            rows={4}
            maxLength={4000}
            placeholder="Ex.: foto de rosto com pele iluminada, fundo rosa claro, luz suave, espaço para o texto em cima"
            value={item.prompt}
            onChange={(prompt) => set({ prompt })}
          />
          <div className="mk-caption-tools">
            <CopyButton text={item.prompt} label="Copiar prompt" />
          </div>
        </details>

        <details className="mk-section" open={Object.keys(item.variables).length > 0}>
          <summary>Variáveis desta peça</summary>
          <small className="mk-hint">
            Detalhes usados para criar esta arte (modelo, cenário, cores). Somam-se às variáveis da
            aba Marca e IA.
          </small>
          <VariablesEditor
            value={item.variables}
            disabled={locked}
            onChange={(variables) => set({ variables })}
          />
        </details>

        <details className="mk-section" open={Boolean(item.notes)}>
          <summary>Anotações</summary>
          <TextAreaField
            label="Anotações"
            rows={3}
            maxLength={1000}
            placeholder="O que funcionou, onde foi usado, o que mudar na próxima"
            value={item.notes}
            onChange={(notes) => set({ notes })}
          />
        </details>

        {error ? (
          <p className="apt-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </QuickModal>
  )
}
