/** Estúdio IA: tipos e rótulos das rotas marketing/ai (ADR-048). */
export type AiInfo = {
  whatsappEnabled?: boolean
  enabled: boolean
  canManage: boolean
  identity: VisualIdentity
  savedIdentity: Partial<VisualIdentity>
  /** Theme of the space: the starting point of the creatives. */
  spaceTheme: string
  themes: { id: string; primary: string; secondary: string; accent: string }[]
  palette: Record<string, string>
  hasLogo: boolean
  business: { whatsapp: string | null; instagram: string | null }
  families: { id: string; label: string; use: string }[]
  services: { id: string; name: string; category?: string; priceCents: number; priceType: string }[]
  promotions: { id: string; name: string; percent: number; serviceIds: string[] }[]
  photos: { id: string; title: string; url: string }[]
  /** Any library photo (client folders too); the "Antes e depois" folder first. */
  beforeAfterPhotos: BeforeAfterPhoto[]
  usage: { images: number; imageLimit: number }
}

export type BeforeAfterPhoto = {
  id: string
  title: string
  url: string
  folder: string
  clientId?: string | null
  clientName?: string | null
  createdAt?: string
}

export type VisualIdentity = {
  primary: string
  secondary: string
  accent: string
  intensity: string
  typography: string
  sophistication: string
  boldness: string
  textAmount: string
  photos: string
  geometry: string
  families: string[]
  tone: string
  avoid: string[]
}

export type Piece = {
  id: string
  format: FormatId
  mode: string
  status: string
  family: string
  version: number
  errorCode: string | null
  issues: string[]
  creativeId: string | null
  approval: string | null
  caption: string
  rating: number | null
  /** Set when the piece is the app banner of a rental. */
  appBanner: 'pending' | 'approved' | 'removed' | null
  /** A banner whose rental or promotion ended: hidden unless the archive is open. */
  archived?: boolean
  /** Set aside by the manager (it can be restored). */
  archivedByHand?: boolean
  /** Last day on the app (rental day or end of the promotion). */
  bannerUntil?: string | null
  /** Days on the app since it was turned on. */
  activeDays?: number | null
  rentalBanner?: boolean
  editable: boolean
  content: Record<string, string> | null
  palette: Record<string, string> | null
  thumbUrl: string | null
  imageUrl: string | null
  downloadUrl: string | null
}

export type Campaign = {
  id: string
  title: string
  kind: string
  createdAt: string
  idea: string
  caption: string
  whatsapp: string
  pieces: Piece[]
  promotionId?: string | null
  packageId?: string | null
}

export type FormatId = 'portrait' | 'square' | 'story' | 'banner'

export const formatOptions: { id: FormatId; label: string; ratio: string }[] = [
  { id: 'portrait', label: 'Feed 4:5 e WhatsApp', ratio: '4 / 5' },
  { id: 'square', label: 'Feed quadrado', ratio: '1 / 1' },
  { id: 'story', label: 'Story', ratio: '9 / 16' },
  { id: 'banner', label: 'Banner do app', ratio: '2 / 1' },
]
export const formatOf = (id: string) =>
  formatOptions.find((item) => item.id === id) ?? formatOptions[0]!

export const pending = (status: string) => !['ready', 'attention', 'failed'].includes(status)

export const statusText: Record<string, string> = {
  queued: 'Na fila',
  directing: 'Planejando a direção',
  generating: 'Criando a imagem',
  composing: 'Montando a peça',
  reviewing: 'Conferindo a qualidade',
  ready: 'Pronta',
  attention: 'Confira antes de usar',
  failed: 'Não deu certo',
}

export const errorText: Record<string, string> = {
  invalid: 'A IA não conseguiu cumprir as regras do pedido. Tente descrever de outro jeito.',
  moderation:
    'A IA não aceitou desenhar essa cena (ela recusa imagens com corpo à mostra). Descreva a pessoa vestida ou coberta, ou peça só o ambiente e os produtos.',
  quota: 'Os créditos de IA acabaram.',
  auth: 'A chave de IA não é mais válida.',
  not_configured: 'A IA não está ligada neste ambiente.',
  rate_limit: 'A IA está muito ocupada. Tente de novo em alguns minutos.',
  unavailable: 'A IA não respondeu. Tente de novo.',
  interrupted: 'A geração foi interrompida. Tente de novo.',
}

export const apiMessage = (message: string) =>
  ({
    'Marketing clinic limit': 'O limite de artes com IA deste mês foi atingido.',
    'Marketing global limit': 'O limite de uso da IA foi atingido. Tente mais tarde.',
    'Marketing AI not configured': 'A IA não está ligada neste ambiente.',
    'Say what to promote': 'Escolha um serviço ou conte o que quer divulgar.',
    'Rental not released': 'Libere o agendamento da locação para criar o banner.',
    'Banner not ready': 'O banner ainda não está pronto.',
    'Piece changed; reload': 'A peça mudou. Feche e abra de novo.',
    'Promotion not available for this service': 'Essa promoção não vale para o serviço escolhido.',
    'Choose before and after photos': 'Escolha uma foto de antes e outra de depois.',
  })[message] ?? 'Não foi possível concluir agora. Tente de novo.'
