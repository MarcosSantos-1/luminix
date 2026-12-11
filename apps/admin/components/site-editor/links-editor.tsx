'use client'

import { Button } from '@heroui/react'
import {
  isMainSiteLink,
  maxSiteLinks,
  siteLinkEffects,
  siteLinkKinds,
  type SiteLink,
  type SiteLinkKind,
} from '@luminix/contracts/site-links'
import {
  CalendarDays,
  Check,
  ChevronDown,
  GripVertical,
  Images,
  Link2,
  ListChecks,
  Lock,
  MapPin,
  MessageCircle,
  Plus,
  Trash2,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import Image from 'next/image'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { HelpTip } from '@/components/manager/settings/settings-kit'
import { TextInputField } from '@/components/ui/fields'

const kindIcons: Partial<Record<SiteLinkKind, LucideIcon>> = {
  booking: CalendarDays,
  client: UserRound,
  services: ListChecks,
  gallery: Images,
  whatsapp: MessageCircle,
  location: MapPin,
  custom: Link2,
}
/** Where each button leads, shown under its text. */
const destinations: Record<SiteLinkKind, string> = {
  booking: 'Agendamento',
  client: 'Área do cliente',
  services: 'Abre a lista de serviços',
  gallery: 'Abre as suas fotos',
  whatsapp: 'Abre a conversa',
  instagram: 'Abre o seu perfil',
  facebook: 'Abre a sua página',
  website: 'Abre o seu site',
  location: 'Abre o Google Maps',
  custom: 'Link personalizado',
}
const socialKinds = ['instagram', 'facebook', 'website'] as const
type Social = (typeof socialKinds)[number]
const isSocial = (kind: string): kind is Social => (socialKinds as readonly string[]).includes(kind)
const buttonColors = [
  '#25d366',
  '#e4405f',
  '#7c3aed',
  '#1d4ed8',
  '#0f766e',
  '#b45309',
  '#111111',
  '#ffffff',
]
export const emojis = [
  '💖',
  '✨',
  '🌸',
  '🌷',
  '🌺',
  '🪷',
  '🌿',
  '🍃',
  '💅',
  '💇‍♀️',
  '💆‍♀️',
  '🧖‍♀️',
  '💄',
  '👁️',
  '🪞',
  '✂️',
  '💈',
  '🧔',
  '🖊️',
  '💎',
  '👑',
  '🎀',
  '⭐',
  '🔥',
  '🤍',
  '🖤',
  '💜',
  '📅',
  '📍',
  '📲',
  '💬',
  '🎁',
]

/** Stable identity of each button, so a row keeps its state when it changes place. */
export function linkKeys(links: SiteLink[]) {
  const seen = new Map<string, number>()
  return links.map(({ kind }) => {
    const nth = seen.get(kind) ?? 0
    seen.set(kind, nth + 1)
    return `${kind}-${nth}`
  })
}

export function EmojiRow({
  label,
  disabled,
  onPick,
}: {
  label: string
  disabled?: boolean
  onPick: (emoji: string) => void
}) {
  return (
    <div className="se-emojis" role="group" aria-label={label}>
      {emojis.map((emoji) => (
        <button key={emoji} type="button" disabled={disabled} onClick={() => onPick(emoji)}>
          {emoji}
        </button>
      ))}
    </div>
  )
}

function KindTile({ kind, origin }: { kind: SiteLinkKind; origin: string }) {
  const Icon = kindIcons[kind]
  return (
    <span className="se-kind" data-kind={kind} aria-hidden>
      {isSocial(kind) ? (
        <Image
          src={`${origin}/clinic/social/${kind}.webp`}
          alt=""
          width={20}
          height={20}
          unoptimized
        />
      ) : Icon ? (
        <Icon size={17} />
      ) : null}
    </span>
  )
}

export type LinkContacts = {
  whatsapp: string
  whatsappError?: string
  instagram: string
  facebook: string
  website: string
  onWhatsapp: (value: string) => void
  onSocial: (kind: Social, value: string) => void
}

/** Buttons of the "links" page: drag to reorder, edit each one in place, add or take off. */
export function LinksEditor({
  links,
  onChange,
  open,
  onOpen,
  origin,
  contacts,
  contactsHidden,
  onShowContacts,
  hasEvaluation,
  hasAddress,
  onGoTo,
}: {
  links: SiteLink[]
  onChange: (links: SiteLink[]) => void
  /** Key (linkKeys) of the button whose settings are open. */
  open: string | null
  onOpen: (key: string | null) => void
  origin: string
  /** null when the account data could not be loaded. */
  contacts: LinkContacts | null
  contactsHidden: boolean
  onShowContacts: () => void
  hasEvaluation: boolean
  hasAddress: boolean
  onGoTo: (tab: 'info' | 'servicos' | 'galeria') => void
}) {
  const list = useRef<HTMLOListElement>(null)
  const latest = useRef(links)
  const stopDrag = useRef<(() => void) | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const keys = linkKeys(links)

  useEffect(() => {
    latest.current = links
  }, [links])
  useEffect(() => () => stopDrag.current?.(), [])

  // Opened from the preview: bring that button's settings into view.
  useEffect(() => {
    if (open)
      list.current
        ?.querySelector(`[data-key="${open}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [open])

  const move = (from: number, to: number) => {
    if (to < 0 || to >= latest.current.length || from === to) return
    // The two main buttons stay above everything else.
    if (isMainSiteLink(latest.current[from].kind) !== isMainSiteLink(latest.current[to].kind))
      return
    const next = [...latest.current]
    next.splice(to, 0, ...next.splice(from, 1))
    latest.current = next
    onChange(next)
  }

  // Pointer events (not HTML5 drag and drop) so it also works with a finger.
  const startDrag = (start: number) => {
    let from = start
    setDragging(start)
    onOpen(null)
    const onMove = (event: PointerEvent) => {
      const rows = [...(list.current?.children ?? [])]
      const scroller = list.current?.closest('.se-panel-body')
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        if (event.clientY > box.bottom - 48) scroller.scrollTop += 14
        else if (event.clientY < box.top + 48) scroller.scrollTop -= 14
      }
      const to = rows.findIndex((row) => {
        const box = row.getBoundingClientRect()
        return event.clientY >= box.top && event.clientY <= box.bottom
      })
      if (to < 0 || to === from) return
      if (isMainSiteLink(latest.current[from].kind) !== isMainSiteLink(latest.current[to].kind))
        return
      const box = rows[to].getBoundingClientRect()
      const middle = box.top + box.height / 2
      if (to > from ? event.clientY < middle : event.clientY > middle) return
      move(from, to)
      from = to
      setDragging(to)
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      stopDrag.current = null
      setDragging(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    stopDrag.current = stop
  }

  const update = (index: number, item: Partial<SiteLink>) =>
    onChange(links.map((entry, position) => (position === index ? { ...entry, ...item } : entry)))
  const remove = (index: number) => {
    onOpen(null)
    onChange(links.filter((_, position) => position !== index))
  }
  const kindLabel = (kind: string) =>
    siteLinkKinds.find((item) => item.kind === kind)?.label ?? kind

  const toggleKind = (kind: SiteLinkKind, label: string) => {
    const present = links.findIndex((item) => item.kind === kind)
    if (kind !== 'custom' && present >= 0) return remove(present)
    const item: SiteLink =
      kind === 'custom' ? { kind, label: 'Meu link', url: '' } : { kind, label }
    // A main button goes back to the top group.
    const at = isMainSiteLink(kind)
      ? links.filter((entry) => isMainSiteLink(entry.kind)).length
      : links.length
    const next = [...links.slice(0, at), item, ...links.slice(at)]
    onChange(next)
    onOpen(linkKeys(next)[at])
  }

  const missing = (item: SiteLink) => {
    if (item.kind === 'custom')
      return /^https?:\/\/\S+$/.test(item.url ?? '') ? '' : 'Falta o endereço'
    if (item.kind === 'location') return hasAddress ? '' : 'Falta o endereço'
    if (!contacts || !(item.kind === 'whatsapp' || isSocial(item.kind))) return ''
    if (contactsHidden) return 'Contatos desligados'
    return contacts[item.kind] ? '' : 'Falta preencher'
  }

  const settings = (item: SiteLink, index: number): ReactNode => {
    const goTo = (tab: 'info' | 'servicos' | 'galeria', label: string) => (
      <Button size="sm" variant="secondary" onPress={() => onGoTo(tab)}>
        {label}
      </Button>
    )
    const contactNote = contactsHidden ? (
      <p className="se-callout">
        WhatsApp e redes estão desligados no site.{' '}
        <button type="button" className="se-inline" onClick={onShowContacts}>
          Ligar agora
        </button>
      </p>
    ) : null
    if (item.kind === 'whatsapp' && contacts)
      return (
        <>
          {contactNote}
          <TextInputField
            label="Número do WhatsApp"
            type="tel"
            inputMode="tel"
            value={contacts.whatsapp}
            placeholder="(11) 99999-9999"
            error={contacts.whatsappError}
            onChange={contacts.onWhatsapp}
          />
        </>
      )
    if (isSocial(item.kind) && contacts) {
      const kind = item.kind
      return (
        <>
          {contactNote}
          <TextInputField
            label={`Seu ${kindLabel(kind)}`}
            value={contacts[kind]}
            maxLength={kind === 'instagram' ? 120 : 300}
            placeholder={
              kind === 'instagram'
                ? '@seuespaco'
                : kind === 'facebook'
                  ? 'facebook.com/seuespaco'
                  : 'seuespaco.com.br'
            }
            onChange={(value) => contacts.onSocial(kind, value)}
          />
        </>
      )
    }
    if (item.kind === 'custom')
      return (
        <TextInputField
          label="Para onde o botão leva"
          value={item.url ?? ''}
          maxLength={300}
          placeholder="https://"
          error={item.url && !/^https?:\/\/\S+$/.test(item.url) ? 'Comece com https://' : undefined}
          onChange={(url) => update(index, { url: url.trim() })}
        />
      )
    if (item.kind === 'booking')
      return (
        <>
          <p className="se-callout">
            {hasEvaluation
              ? 'Abre o agendamento online, com a avaliação em primeiro lugar.'
              : 'Você não tem um serviço de avaliação, então este botão leva à área do cliente.'}
          </p>
          {goTo('servicos', 'Ver serviços')}
        </>
      )
    if (item.kind === 'client')
      return (
        <p className="se-callout">
          Leva o cliente à área dele (agendamentos e planos). É um botão principal e fica sempre na
          página, mas você escolhe a posição e o texto.
        </p>
      )
    if (item.kind === 'location') return goTo('info', 'Editar endereço')
    if (item.kind === 'services') return goTo('servicos', 'Escolher serviços e fotos')
    if (item.kind === 'gallery') return goTo('galeria', 'Gerenciar fotos')
    return null
  }

  return (
    <>
      <h2>
        <Link2 size={17} aria-hidden /> Botões da página
        <span className="se-count">
          {links.length}/{maxSiteLinks}
        </span>
        <HelpTip title="Como organizar?">
          Arraste pela alça para mudar a posição. Toque em um botão para mudar o texto, a cor ou
          para onde ele leva. No site ao lado, passe o mouse sobre um botão para editar ou remover.
        </HelpTip>
      </h2>
      <div className="se-icon-all">
        <Button
          size="sm"
          variant="secondary"
          onPress={() =>
            onChange(
              links.map((item) =>
                isSocial(item.kind) || item.kind === 'whatsapp' ? { ...item, compact: true } : item,
              ),
            )
          }
        >
          Redes só com ícone
        </Button>
        <Button
          size="sm"
          variant="ghost"
          isDisabled={!links.some((item) => item.compact)}
          onPress={() => onChange(links.map((item) => ({ ...item, compact: false })))}
        >
          Todos com texto
        </Button>
      </div>
      <ol className="se-links" ref={list}>
        {links.map((item, index) => {
          const key = keys[index]
          const expanded = open === key
          const warning = missing(item)
          const main = isMainSiteLink(item.kind)
          return (
            <li
              key={key}
              data-key={key}
              className={[expanded ? 'is-open' : '', dragging === index ? 'is-dragging' : '']
                .filter(Boolean)
                .join(' ')}
            >
              <div className="se-link-row">
                <button
                  type="button"
                  className="se-grip"
                  aria-label={`Mover “${item.label}”: arraste ou use as setas`}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    event.preventDefault()
                    startDrag(index)
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                    event.preventDefault()
                    onOpen(null)
                    move(index, index + (event.key === 'ArrowUp' ? -1 : 1))
                  }}
                >
                  <GripVertical size={16} aria-hidden />
                </button>
                <button
                  type="button"
                  className="se-link-open"
                  aria-expanded={expanded}
                  onClick={() => onOpen(expanded ? null : key)}
                >
                  <KindTile kind={item.kind} origin={origin} />
                  <span>
                    <strong>{item.label || kindLabel(item.kind)}</strong>
                    <small className={warning ? 'is-warning' : undefined}>
                      {warning || (main ? 'Botão principal' : destinations[item.kind])}
                    </small>
                  </span>
                  {item.color ? (
                    <i className="se-dot" style={{ background: item.color }} aria-hidden />
                  ) : null}
                  <ChevronDown size={16} aria-hidden />
                </button>
              </div>
              {expanded ? (
                <div className="se-link-body">
                  <TextInputField
                    label="Texto do botão"
                    value={item.label}
                    maxLength={60}
                    onChange={(label) => update(index, { label })}
                  />
                  <EmojiRow
                    label="Colocar emoji no botão"
                    disabled={item.label.length > 56}
                    onPick={(emoji) => update(index, { label: `${emoji} ${item.label}` })}
                  />
                  {settings(item, index)}
                  {!main ? (
                    <label className="se-compact">
                      <input
                        type="checkbox"
                        checked={Boolean(item.compact)}
                        onChange={(event) => update(index, { compact: event.target.checked })}
                      />
                      Só o ícone (fica ao lado dos outros ícones)
                    </label>
                  ) : null}
                  <div className="se-colors" role="group" aria-label="Estilo do botão">
                    <span>Estilo do botão</span>
                    <button
                      type="button"
                      className="se-color is-auto"
                      aria-pressed={!item.effect}
                      onClick={() => update(index, { effect: undefined })}
                    >
                      Padrão
                    </button>
                    {siteLinkEffects.map(({ id, label }) => (
                      <button
                        key={id}
                        type="button"
                        className="se-color is-auto"
                        aria-pressed={item.effect === id}
                        onClick={() => update(index, { effect: id })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="se-colors" role="group" aria-label="Cor de fundo do botão">
                    <span>Cor do botão</span>
                    <button
                      type="button"
                      className="se-color is-auto"
                      aria-pressed={!item.color}
                      onClick={() => update(index, { color: undefined })}
                    >
                      Padrão
                    </button>
                    {buttonColors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className="se-color"
                        style={{ background: color }}
                        aria-label={`Cor ${color}`}
                        aria-pressed={item.color === color}
                        onClick={() => update(index, { color })}
                      />
                    ))}
                    <label className="se-color is-custom" title="Outra cor">
                      <Plus size={13} aria-hidden />
                      <input
                        type="color"
                        value={item.color ?? '#e72875'}
                        aria-label="Escolher outra cor"
                        onChange={(event) => update(index, { color: event.target.value })}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    className="se-inline"
                    onClick={() =>
                      onChange(
                        links.map((entry) => ({
                          ...entry,
                          color: item.color,
                          effect: item.effect,
                        })),
                      )
                    }
                  >
                    Usar esta cor e estilo em todos os botões
                  </button>
                  {item.kind !== 'client' ? (
                    <button type="button" className="se-remove" onClick={() => remove(index)}>
                      <Trash2 size={14} aria-hidden /> Tirar da página
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
      <div className="se-link-add">
        <span>
          <Plus size={15} aria-hidden /> Adicionar botão
        </span>
        <div>
          {siteLinkKinds.map(({ kind, label }) => {
            const used = kind !== 'custom' && links.some((item) => item.kind === kind)
            const locked = kind === 'client'
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={used}
                disabled={locked || (!used && links.length >= maxSiteLinks)}
                title={
                  locked
                    ? 'Botão principal: fica sempre na página'
                    : used
                      ? 'Toque para tirar da página'
                      : 'Toque para adicionar'
                }
                onClick={() => toggleKind(kind, label)}
              >
                <KindTile kind={kind} origin={origin} />
                <span>{label}</span>
                {locked ? (
                  <Lock size={13} aria-hidden />
                ) : used ? (
                  <Check size={14} strokeWidth={3} aria-hidden />
                ) : (
                  <Plus size={14} aria-hidden />
                )}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
