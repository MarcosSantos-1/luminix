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
  { kind: 'client', label: 'Acessar Meu Espaço' },
  { kind: 'custom', label: 'Link personalizado' },
] as const

export type SiteLinkKind = (typeof siteLinkKinds)[number]['kind']
export type SiteLink = { kind: SiteLinkKind; label: string; url?: string }

export const defaultSiteLinks: SiteLink[] = [
  { kind: 'booking', label: 'Agendar avaliação' },
  { kind: 'services', label: 'Serviços e valores' },
  { kind: 'gallery', label: 'Galeria de fotos' },
  { kind: 'whatsapp', label: 'Falar no WhatsApp' },
  { kind: 'instagram', label: 'Instagram' },
  { kind: 'location', label: 'Como chegar' },
]
