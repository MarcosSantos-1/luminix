'use client'

import { Button } from '@heroui/react'
import { Check, Copy, Send, Trash2 } from 'lucide-react'
import { useState } from 'react'
import {
  DateInputField,
  TextAreaField,
  TextInputField,
  TimeInputField,
} from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from '../settings/clinic-api'
import { MarketingArtAction } from './marketing-art-action'
import { channels, formats, iso, type Post } from './marketing-model'
import { ChannelIcon, Chips } from './marketing-visuals'

export function PostEditor({
  api,
  initial,
  isNew,
  canManage,
  logoUrl,
  onClose,
}: {
  api: ClinicApi
  initial: Post
  isNew: boolean
  canManage: boolean
  logoUrl?: string | null
  onClose: (changed?: boolean) => void
}) {
  const [post, setPost] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const set = (patch: Partial<Post>) => setPost((current) => ({ ...current, ...patch }))

  async function save() {
    if (!post.title.trim()) return setError('Dê um nome para a postagem.')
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
        status: post.scheduledOn ? post.status : 'idea',
        mediaItemId: post.mediaItemId,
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

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      className="mk-modal"
      title={isNew ? 'Nova postagem' : initial.title}
      subtitle="Escreva a legenda, escolha onde e quando. A publicação ainda é feita por você."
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
        <MarketingArtAction
          title={post.title}
          variables={post.variables}
          url={post.mediaUrl}
          logoUrl={logoUrl}
        />
        <TextInputField
          label="Sobre o que é"
          maxLength={120}
          placeholder="Ex.: Antes e depois da limpeza de pele"
          value={post.title}
          onChange={(title) => set({ title })}
        />
        <span className="mk-label">Onde vai postar</span>
        <Chips
          multiple
          label="Onde vai postar"
          value={post.channels}
          options={channels.map((item) => ({
            id: item.id,
            label: (
              <>
                <ChannelIcon id={item.id} /> {item.label}
              </>
            ),
          }))}
          onChange={(id) =>
            set({
              channels: post.channels.includes(id)
                ? post.channels.filter((entry) => entry !== id)
                : [...post.channels, id],
            })
          }
        />
        <span className="mk-label">Formato</span>
        <Chips
          label="Formato"
          value={post.format}
          options={formats}
          onChange={(format) => set({ format })}
        />
        <div className="mk-when">
          <DateInputField
            label="Data"
            min={iso(new Date())}
            value={post.scheduledOn ?? ''}
            onChange={(scheduledOn) =>
              set({
                scheduledOn: scheduledOn || null,
                status: scheduledOn && post.status === 'idea' ? 'planned' : post.status,
              })
            }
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
          <div className="mk-row">
            <Chips
              label="Situação"
              value={post.status}
              options={[
                { id: 'planned', label: 'Agendado' },
                { id: 'published', label: 'Publicado' },
              ]}
              onChange={(status) => set({ status })}
            />
            <Button
              size="sm"
              variant="ghost"
              onPress={() => set({ scheduledOn: null, status: 'idea' })}
            >
              Guardar sem data
            </Button>
          </div>
        ) : null}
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
              <Send size={14} aria-hidden /> Enviar no WhatsApp
            </a>
          ) : null}
        </div>
        {error ? (
          <p className="apt-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </QuickModal>
  )
}
