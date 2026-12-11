/**
 * Buttons of the "links" page style (tipo Linktree, 0084). The API accepts these kinds; only
 * `custom` carries its own url (http/https). The others resolve on the site from the space's data.
 */
export const siteLinkKinds = [
  { kind: 'booking', label: 'Agendar avaliação' },
  { kind: 'services', label: 'Serviços e valores' },
  { kind: 'gallery', label: 'Galeria de fotos' },
  { kind: 'whatsapp', label: 'Falar no WhatsApp' },
  { kind: 'instagram', label: 'Instagram' },
  { kind: 'facebook', label: 'Facebook' },
  { kind: 'website', label: 'Site' },
  { kind: 'location', label: 'Como chegar' },
  { kind: 'client', label: 'Acessar Minha área' },
  { kind: 'custom', label: 'Link personalizado' },
] as const

export type SiteLinkKind = (typeof siteLinkKinds)[number]['kind']
/** Finish of one button, painted with its color (or the theme's). */
export const siteLinkEffects = [
  { id: 'solid', label: 'Sólido' },
  { id: 'gradient', label: 'Degradê' },
  { id: 'neon', label: 'Neon' },
  { id: 'glass', label: 'Vidro' },
  { id: 'outline', label: 'Contorno' },
] as const
export type SiteLinkEffect = (typeof siteLinkEffects)[number]['id']

/** `color` is the button's own background (#rrggbb). */
export type SiteLink = {
  kind: SiteLinkKind
  label: string
  url?: string
  color?: string
  effect?: SiteLinkEffect
  /** Only the icon, side by side with the other icon buttons. Never on the two main buttons. */
  compact?: boolean
}

export const maxSiteLinks = 12
/** Booking and the client area: always highlighted by the page's own style. */
export const isMainSiteLink = (kind: string) => kind === 'booking' || kind === 'client'

export const defaultSiteLinks: SiteLink[] = [
  { kind: 'booking', label: 'Agendar avaliação' },
  { kind: 'client', label: 'Acessar Minha área' },
  { kind: 'services', label: 'Serviços e valores' },
  { kind: 'gallery', label: 'Galeria de fotos' },
  { kind: 'whatsapp', label: 'Falar no WhatsApp' },
  { kind: 'instagram', label: 'Instagram' },
  { kind: 'location', label: 'Como chegar' },
]

/**
 * The buttons a page shows. The two main ones (booking and client area) always come first, in the
 * order the space chose between them. The client area is always reachable.
 */
export function resolveSiteLinks<T extends { kind: string; label: string }>(
  links: T[] | null | undefined,
): (T | SiteLink)[] {
  const list: (T | SiteLink)[] = links?.length ? [...links] : [...defaultSiteLinks]
  if (!list.some((item) => item.kind === 'client'))
    list.splice(list.findIndex((item) => item.kind === 'booking') + 1, 0, {
      kind: 'client',
      label: 'Acessar Minha área',
    })
  const main = list.filter((item) => isMainSiteLink(item.kind))
  return [...main, ...list.filter((item) => !isMainSiteLink(item.kind))].slice(0, maxSiteLinks)
}
