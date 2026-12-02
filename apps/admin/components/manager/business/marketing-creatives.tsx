'use client'

import { Button } from '@heroui/react'
import { Check, Columns2, Copy, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { SearchInput, TextAreaField, TextInputField } from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { LoadError, SettingsSkeleton } from '../settings/settings-kit'
import { TagInput } from './marketing-kit'
import { MarketingArtAction } from './marketing-art-action'
import { readMarketingArt } from './marketing-art'
import { Chips, Panel, Poster, photoFor, type PosterShape } from './marketing-visuals'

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
  { id: 'image', label: 'Arte' },
  { id: 'carousel', label: 'Carrossel' },
  { id: 'video', label: 'Vídeo' },
  { id: 'story', label: 'Story' },
  { id: 'text', label: 'Só texto' },
]
const statuses = [
  { id: 'draft', label: 'Rascunho' },
  { id: 'approved', label: 'Aprovado' },
  { id: 'published', label: 'Publicado' },
  { id: 'archived', label: 'Arquivado' },
]
const kindOf = (id: string) => kinds.find((item) => item.id === id) ?? kinds[0]!
const statusOf = (id: string) => statuses.find((item) => item.id === id) ?? statuses[0]!
const shapes: PosterShape[] = ['arch', 'split', 'blob']

/**
 * Criativos: a biblioteca de peças do espaço, em formato de galeria. Cada uma guarda a arte, a
 * legenda, as hashtags, a instrução para a IA e notas (as variáveis da geração são preservadas,
 * mas não aparecem). Quando a IA chegar, o que ela gerar entra aqui para aprovar.
 */
export function MarketingCreatives({
  api,
  onCompose,
  logoUrl,
  color,
  brandName,
}: {
  api: ClinicApi
  onCompose?: () => void
  logoUrl?: string | null
  color: string
  brandName: string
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
      <Panel
        title="Sua biblioteca"
        hint="Artes e legendas que funcionam, prontas para reaproveitar."
        actions={
          canManage ? (
            <>
              {onCompose ? (
                <Button size="sm" variant="secondary" onPress={onCompose}>
                  <Columns2 size={15} aria-hidden /> Antes e depois
                </Button>
              ) : null}
              <Button size="sm" onPress={() => setEditing(blank())}>
                <Plus size={15} aria-hidden /> Novo criativo
              </Button>
            </>
          ) : null
        }
      >
        <div className="mk-filters">
          <SearchInput
            ariaLabel="Buscar criativos"
            placeholder="Buscar por título, legenda ou hashtag"
            value={query}
            onChange={setQuery}
          />
          <Chips
            scroll
            label="Situação"
            value={status}
            options={[{ id: 'active', label: 'Em uso' }, ...statuses].map((item) => ({
              id: item.id,
              label: (
                <>
                  {item.label} <em>{count(item.id)}</em>
                </>
              ),
            }))}
            onChange={setStatus}
          />
          <Chips
            scroll
            label="Quem criou"
            value={source}
            options={[
              { id: 'all', label: 'Todos' },
              { id: 'manual', label: 'Feitos pela equipe' },
              { id: 'ai', label: 'Gerados pela IA' },
            ]}
            onChange={setSource}
          />
        </div>

        {shown.length ? (
          <ul className="mk-gallery">
            {shown.map((item, index) => {
              const art = readMarketingArt(item.variables)
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => setEditing(item)}>
                    {item.mediaUrl ? (
                      <span className="mk-gallery-photo">
                        {/* eslint-disable-next-line @next/next/no-img-element -- signed private URL */}
                        <img src={item.mediaUrl} alt="" loading="lazy" decoding="async" />
                      </span>
                    ) : (
                      <Poster
                        shape={art || item.kind === 'text' ? 'blob' : shapes[index % 3]}
                        color={art?.color ?? color}
                        photo={art || item.kind === 'text' ? null : photoFor(item.title)}
                        eyebrow={art?.name || brandName}
                        title={art?.title || item.title}
                      />
                    )}
                    <span className="mk-gallery-copy">
                      <strong>{item.title}</strong>
                      <small>
                        <i data-status={item.status}>{statusOf(item.status).label}</i>
                        {kindOf(item.kind).label}
                        {item.source === 'ai' ? ' · IA' : ''}
                      </small>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="mk-empty">
            <strong>{list.length ? 'Nada com esse filtro.' : 'Sua biblioteca está vazia.'}</strong>
            <small>
              Guarde aqui as artes e legendas que funcionam. O que a IA criar também vai aparecer
              aqui, para você aprovar.
            </small>
            {canManage && !list.length ? (
              <Button size="sm" onPress={() => setEditing(blank())}>
                <Plus size={15} aria-hidden /> Criar o primeiro
              </Button>
            ) : null}
          </div>
        )}
      </Panel>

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
      className="mk-modal"
      title={isNew ? 'Novo criativo' : initial.title}
      subtitle={
        item.source === 'ai'
          ? 'Gerado pela IA. Revise e aprove antes de publicar.'
          : 'Guarde o que funciona para reaproveitar.'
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
        <Chips
          label="Tipo"
          value={item.kind}
          options={kinds}
          disabled={locked}
          onChange={(kind) => set({ kind })}
        />
        <span className="mk-label">Situação</span>
        <Chips
          label="Situação"
          value={item.status}
          options={statuses}
          disabled={locked}
          onChange={(status) => set({ status })}
        />
        <TextAreaField
          label="Legenda"
          rows={5}
          maxLength={2200}
          placeholder="O texto que vai com a arte."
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
        <div className="mk-row">
          <CopyButton text={captionWithTags} label="Copiar legenda e hashtags" />
        </div>
        <TextAreaField
          label="Como a arte deve ser (para a IA)"
          rows={3}
          maxLength={4000}
          placeholder="Ex.: rosto com pele iluminada, fundo claro, espaço para o título em cima"
          value={item.prompt}
          onChange={(prompt) => set({ prompt })}
        />
        <TextAreaField
          label="Anotações da equipe"
          rows={2}
          maxLength={1000}
          placeholder="O que funcionou, onde foi usado, o que mudar na próxima"
          value={item.notes}
          onChange={(notes) => set({ notes })}
        />

        {error ? (
          <p className="apt-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </QuickModal>
  )
}
