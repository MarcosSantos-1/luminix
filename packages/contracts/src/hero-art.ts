/**
 * Hero personalizável do site do espaço: fundo (cobre 100% da largura) e ilustração principal
 * (recortada, ancorada embaixo à direita sobre a onda). Os arquivos ficam em
 * apps/web/public/clinic/hero-bg e hero-art. A API aceita só estes ids (public_showcase.hero, 0083).
 */
/** `solo`: the photo already has a person in it, so no illustration goes on top. */
export const heroBackgrounds = [
  { id: 'clinica-espelho', label: 'Clínica com espelho iluminado' },
  { id: 'facial-elegante', label: 'Clínica facial elegante', solo: true },
  { id: 'salao-flores', label: 'Salão com espelho e flores' },
  { id: 'unhas-acolhedor', label: 'Estúdio de unhas acolhedor' },
  { id: 'unhas-bancada', label: 'Nail studio com bancada escura' },
  { id: 'tatuagem-luz-baixa', label: 'Estúdio de tatuagem em luz baixa' },
  { id: 'tatuagem-sofisticado', label: 'Estúdio de tatuagem sofisticado' },
] as { id: string; label: string; solo?: boolean }[]

export const heroArts = [
  { id: 'cabelo-ondulado', label: 'Cabelo castanho ondulado', wide: false },
  { id: 'barba', label: 'Aparo de barba', wide: false },
  { id: 'tatuada', label: 'Mulher tatuada', wide: false },
  { id: 'piercing', label: 'Retrato com piercings', wide: false },
  { id: 'maca-relax', label: 'Cliente na maca (facial)', wide: false },
  { id: 'maca-estetica', label: 'Cliente na maca (corporal)', wide: true },
  { id: 'depilacao', label: 'Aplicação de cera', wide: true },
  { id: 'maos-unhas', label: 'Mãos com unhas decoradas', wide: true },
] as const

export type HeroBackground = string
export type HeroArt = (typeof heroArts)[number]['id']
export type HeroChoice = { bg?: string; art?: string }

export const heroBackgroundIds = heroBackgrounds.map((item) => item.id) as string[]
export const heroArtIds = heroArts.map((item) => item.id) as string[]

/** Duplas sugeridas por categoria do espaço (ponto de partida; o espaço pode trocar). */
export const heroPairs: Record<string, { bg: HeroBackground; art: HeroArt | '' }> = {
  cabelo: { bg: 'salao-flores', art: 'cabelo-ondulado' },
  barbearia: { bg: 'tatuagem-sofisticado', art: 'barba' },
  tatuagem: { bg: 'tatuagem-luz-baixa', art: 'tatuada' },
  piercing: { bg: 'tatuagem-sofisticado', art: 'piercing' },
  unhas: { bg: 'unhas-acolhedor', art: 'maos-unhas' },
  depilacao: { bg: 'clinica-espelho', art: 'depilacao' },
  'estetica-facial': { bg: 'facial-elegante', art: '' },
  'estetica-corporal': { bg: 'clinica-espelho', art: 'maca-estetica' },
  'estetica-avancada': { bg: 'clinica-espelho', art: 'maca-relax' },
  massoterapia: { bg: 'clinica-espelho', art: 'maca-estetica' },
}

/** Resolves a saved choice to file paths; unknown ids are ignored (falls back to the old hero). */
export function heroFiles(choice: HeroChoice | null | undefined) {
  const background = heroBackgrounds.find((item) => item.id === choice?.bg) ?? null
  const bg = background?.id ?? null
  const solo = Boolean(background?.solo)
  const art = solo ? null : (heroArts.find((item) => item.id === choice?.art) ?? null)
  return {
    bg: bg ? `/clinic/hero-bg/${bg}.webp` : null,
    /** No illustration at all, not even the category portrait. */
    solo,
    art: art ? `/clinic/hero-art/${art.id}.webp` : null,
    wide: art?.wide ?? false,
  }
}
