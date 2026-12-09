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
/** `color` is the button's own background (#rrggbb); the two main buttons never use it. */
export type SiteLink = { kind: SiteLinkKind; label: string; url?: string; color?: string }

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
 * The buttons a page shows. The client area is always reachable: a list saved without it gets
 * it right below the booking button (or on top).
 */
export function resolveSiteLinks<T extends { kind: string; label: string }>(
  links: T[] | null | undefined,
): (T | SiteLink)[] {
  const list: (T | SiteLink)[] = links?.length ? [...links] : [...defaultSiteLinks]
  if (list.some((item) => item.kind === 'client')) return list
  list.splice(list.findIndex((item) => item.kind === 'booking') + 1, 0, {
    kind: 'client',
    label: 'Acessar Minha área',
  })
  return list.slice(0, maxSiteLinks)
}
