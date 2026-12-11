/**
 * Look of the public site (public_showcase.layout, 0085). The API accepts only these values;
 * missing keys use the first option of each list.
 */
export const siteLayoutOptions = {
  surface: [
    { id: 'light', label: 'Clara', description: 'Fundo claro nas cores do tema' },
    { id: 'dark', label: 'Todo preto', description: 'Fundo preto, visual noturno' },
  ],
  packages: [
    { id: 'below', label: 'Abaixo dos destaques', description: 'Depois dos serviços' },
    { id: 'above', label: 'Acima dos destaques', description: 'Antes dos serviços' },
    { id: 'hidden', label: 'Não mostrar', description: 'Sem seção de pacotes' },
  ],
  services: [
    { id: 'list', label: 'Lista', description: 'Foto ao lado do texto' },
    { id: 'grid', label: 'Grade', description: 'Foto em cima, 4 por linha' },
    { id: 'bento', label: 'Bento', description: 'Um destaque grande' },
    { id: 'carousel', label: 'Carrossel', description: 'Arrastar para o lado' },
  ],
  font: [
    { id: 'modern', label: 'Moderna', description: 'Limpa e atual' },
    { id: 'elegant', label: 'Elegante', description: 'Com serifa, sofisticada' },
    { id: 'bold', label: 'Marcante', description: 'Títulos fortes' },
  ],
  radius: [
    { id: 'soft', label: 'Suaves', description: 'Cantos médios' },
    { id: 'round', label: 'Redondos', description: 'Bem arredondados' },
    { id: 'square', label: 'Retos', description: 'Cantos discretos' },
  ],
  buttons: [
    { id: 'glass', label: 'Vidro', description: 'Translúcidos' },
    { id: 'solid', label: 'Sólidos', description: 'Brancos' },
    { id: 'outline', label: 'Contorno', description: 'Só a borda' },
  ],
  bgFit: [
    { id: 'split', label: 'Ao lado', description: 'No celular, preenche a tela' },
    { id: 'cover', label: 'Preencher', description: 'A foto cobre a tela' },
    { id: 'blur', label: 'Desfocada', description: 'Fundo suave' },
  ],
  linksMain: [
    { id: 'stack', label: 'Um sobre o outro', description: 'Botões largos' },
    { id: 'row', label: 'Lado a lado', description: 'Ocupa menos espaço' },
  ],
  iconSize: [
    { id: 'large', label: 'Grande' },
    { id: 'small', label: 'Pequeno' },
  ],
  iconStyle: [
    { id: 'color', label: 'Colorido', description: 'Fundo na cor da rede' },
    { id: 'glass', label: 'Vidro', description: 'Fundo translúcido' },
    { id: 'outline', label: 'Contorno', description: 'Só a borda' },
    { id: 'plain', label: 'Sem fundo', description: 'Só o ícone branco' },
  ],
  bgFocus: [
    { id: 'top', label: 'Topo' },
    { id: 'center', label: 'Centro' },
    { id: 'bottom', label: 'Base' },
  ],
} as const

type Ids<K extends keyof typeof siteLayoutOptions> = (typeof siteLayoutOptions)[K][number]['id']
export type SiteLayout = {
  surface?: Ids<'surface'>
  packages?: Ids<'packages'>
  services?: Ids<'services'>
  font?: Ids<'font'>
  radius?: Ids<'radius'>
  buttons?: Ids<'buttons'>
  bgFit?: Ids<'bgFit'>
  bgFocus?: Ids<'bgFocus'>
  /** "links" page: how the two main buttons sit, and the look of the icon-only buttons. */
  linksMain?: Ids<'linksMain'>
  iconSize?: Ids<'iconSize'>
  iconStyle?: Ids<'iconStyle'>
  /** "links" page: show the featured services under the buttons (default on). */
  linksFeatured?: boolean
  linksGallery?: boolean
}

/** Resolves a saved layout; unknown values fall back to the default of each option. */
export function siteLayout(value: unknown): Required<SiteLayout> {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const pick = <K extends keyof typeof siteLayoutOptions>(key: K): Ids<K> => {
    const options = siteLayoutOptions[key] as readonly { id: string }[]
    return (options.find((item) => item.id === raw[key])?.id ?? options[0].id) as Ids<K>
  }
  return {
    surface: pick('surface'),
    packages: pick('packages'),
    services: pick('services'),
    font: pick('font'),
    radius: pick('radius'),
    buttons: pick('buttons'),
    bgFit: pick('bgFit'),
    bgFocus: pick('bgFocus'),
    linksMain: pick('linksMain'),
    iconSize: pick('iconSize'),
    iconStyle: pick('iconStyle'),
    linksFeatured: raw.linksFeatured !== false,
    linksGallery: raw.linksGallery !== false,
  }
}
