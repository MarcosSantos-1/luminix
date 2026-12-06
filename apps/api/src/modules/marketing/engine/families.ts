/**
 * Famílias de direção artística. Nenhuma tem cor fixa: as cores vêm da identidade do espaço.
 * `layouts` são pontos de partida que a direção de arte varia (posição, escala, recorte), para a
 * mesma família não repetir a mesma composição.
 */
export const familyIds = [
  'bold_editorial',
  'luxury_beauty',
  'geometric_pop',
  'organic_creative',
  'commercial_impact',
  'seasonal_campaign',
  'product_spotlight',
  'clinical_modern',
  'urban_alternative',
  'conceptual_campaign',
] as const
export type FamilyId = (typeof familyIds)[number]

export const fontPairs = [
  'editorial_serif',
  'luxury_serif',
  'impact_condensed',
  'geometric_bold',
  'soft_script',
  'modern_clean',
  'tattoo_gothic',
  'street_marker',
  'tall_poster',
] as const
export type FontPair = (typeof fontPairs)[number]

export type Family = {
  id: FamilyId
  label: string
  composition: string
  typography: string
  photography: string
  texture: string
  geometry: string
  use: string
  fonts: FontPair[]
  layouts: string[]
}

export const families: Record<FamilyId, Family> = {
  bold_editorial: {
    id: 'bold_editorial',
    label: 'Editorial marcante',
    composition:
      'Capa de revista: uma foto forte e um título enorme que disputa espaço com ela; assimetria e muito respiro.',
    typography: 'Serifa de alto contraste em tamanho grande, apoio pequeno e espaçado.',
    photography: 'Retrato de perfil ou close, luz direcional, pele com textura real.',
    texture: 'Granulado fino de impressão.',
    geometry: 'Um recorte curvo ou bloco de cor que invade a foto.',
    use: 'Serviços de pele, cabelo, institucional.',
    fonts: ['editorial_serif', 'luxury_serif', 'tall_poster'],
    layouts: [
      'título gigante no topo esquerdo, rosto ocupando a direita até a base',
      'meia lua de cor lisa à esquerda com o texto, perfil à direita',
      'foto sangrando, título na base cruzando o ombro da modelo',
    ],
  },
  luxury_beauty: {
    id: 'luxury_beauty',
    label: 'Beleza de luxo',
    composition: 'Centralizada ou em eixo, poucos elementos, hierarquia calma.',
    typography: 'Serifa elegante, caixa baixa ampla, espaçamento generoso no apoio.',
    photography: 'Luz suave e quente, close de pele, tecido, mármore, gesto das mãos.',
    texture: 'Papel acetinado, sombra projetada de planta.',
    geometry: 'Arco, moldura fina, linha única.',
    use: 'Spa, tratamentos premium, presentes.',
    fonts: ['luxury_serif', 'editorial_serif', 'soft_script'],
    layouts: [
      'título no topo em eixo central, foto em arco abaixo',
      'foto inteira com título fino sobre área escura lateral',
      'objeto ou gesto pequeno ao centro com muito espaço negativo',
    ],
  },
  geometric_pop: {
    id: 'geometric_pop',
    label: 'Geométrica pop',
    composition:
      'Blocos, círculos e diagonais que organizam a leitura; pessoa recortada na frente.',
    typography: 'Sans geométrica pesada, palavras quebradas em linhas.',
    photography: 'Retrato de estúdio recortável, expressão viva.',
    texture: 'Granulado e padrão discreto.',
    geometry: 'Círculos grandes, faixas diagonais, cápsulas.',
    use: 'Novidades, combos, público jovem.',
    fonts: ['geometric_bold', 'impact_condensed'],
    layouts: [
      'círculo grande atrás da pessoa, título à esquerda',
      'faixa diagonal dividindo foto e texto',
      'grade assimétrica de dois blocos de cor e uma foto',
    ],
  },
  organic_creative: {
    id: 'organic_creative',
    label: 'Orgânica criativa',
    composition: 'Formas fluidas, flores ou ingredientes entrando pelas bordas, camadas.',
    typography: 'Serifa pesada com palavra manuscrita sobreposta.',
    photography: 'Retrato alegre ou mãos, com elementos naturais em primeiro plano.',
    texture: 'Papel, recorte rasgado, desenho de linha ao fundo.',
    geometry: 'Mancha orgânica, borda ondulada, pétalas.',
    use: 'Depilação, sobrancelhas, corpo, autocuidado.',
    fonts: ['soft_script', 'editorial_serif', 'geometric_bold'],
    layouts: [
      'mancha de cor ocupando o centro, título empilhado à esquerda, pessoa à direita',
      'elementos naturais nos cantos opostos, título atravessando o meio',
      'moldura ondulada com pessoa saindo da borda',
    ],
  },
  commercial_impact: {
    id: 'commercial_impact',
    label: 'Oferta com impacto',
    composition: 'Oferta em primeiro lugar: nome do serviço grande, preço como segundo herói.',
    typography: 'Sans condensada ou geométrica pesada; preço enorme com centavos menores.',
    photography: 'Procedimento real ou rosto, luz limpa.',
    texture: 'Cor chapada forte, granulado leve.',
    geometry: 'Etiqueta de preço sólida, cantos assimétricos, diagonal.',
    use: 'Promoções, preço especial, agenda aberta.',
    fonts: ['geometric_bold', 'impact_condensed', 'tall_poster'],
    layouts: [
      'foto no topo e bloco de cor na base com preço grande',
      'texto e preço em coluna à esquerda, foto à direita',
      'título gigante no topo, foto ao centro, etiqueta de preço sobreposta',
    ],
  },
  seasonal_campaign: {
    id: 'seasonal_campaign',
    label: 'Data comemorativa',
    composition:
      'A tipografia é o personagem; palavra grande em sílabas empilhadas, com objeto simbólico.',
    typography: 'Serifa expressiva ou manuscrita, mistura de pesos, entrelinha apertada.',
    photography: 'Flores, fita, presente ou retrato afetivo; pode não ter pessoa.',
    texture: 'Papel colorido, relevo, sombra suave de objeto.',
    geometry: 'Numeral ou silhueta grande ao fundo em tom sobre tom.',
    use: 'Datas comemorativas e meses temáticos.',
    fonts: ['editorial_serif', 'soft_script', 'luxury_serif'],
    layouts: [
      'palavra empilhada ao centro com flores entre as letras',
      'objeto de um lado, palavra grande do outro sobre fundo claro',
      'fundo de cor intensa, título gigante no topo e objeto subindo da base',
    ],
  },
  product_spotlight: {
    id: 'product_spotlight',
    label: 'Produto em destaque',
    composition: 'Um objeto protagonista, grande, em ângulo, com elementos que explicam.',
    typography: 'Sans de peso alternado, título curto.',
    photography: 'Foto de produto ou mão segurando, sombra real, ingredientes desfocados.',
    texture: 'Superfície lisa, respingo ou pedra.',
    geometry: 'Pódio, círculo de linha, faixa.',
    use: 'Produtos, kits, vale-presente.',
    fonts: ['geometric_bold', 'modern_clean', 'luxury_serif'],
    layouts: [
      'produto à direita em diagonal, título à esquerda',
      'produto ao centro sobre pódio, título acima',
      'produto cortado pela borda inferior, título enorme atrás',
    ],
  },
  clinical_modern: {
    id: 'clinical_modern',
    label: 'Clínica moderna',
    composition: 'Grade clara, informação organizada, confiança sem parecer aplicativo.',
    typography: 'Sans limpa com um destaque pesado.',
    photography: 'Profissional ou procedimento com luvas, ambiente claro e real.',
    texture: 'Quase nenhuma.',
    geometry: 'Painel de canto assimétrico, faixa lateral.',
    use: 'Procedimentos, conteúdo educativo, avaliação.',
    fonts: ['modern_clean', 'geometric_bold', 'editorial_serif'],
    layouts: [
      'painel de cor à esquerda com título, profissional à direita',
      'título no topo centralizado, foto do procedimento embaixo',
      'foto inteira com faixa sólida na base',
    ],
  },
  urban_alternative: {
    id: 'urban_alternative',
    label: 'Urbana alternativa',
    composition: 'Pôster de rua: contraste alto, recortes, tipografia grande e imperfeita.',
    typography: 'Condensada, gótica ou pincel; caixa alta.',
    photography: 'Luz dura, fundo escuro ou concreto, detalhe de agulha, tinta, pele tatuada.',
    texture: 'Fotocópia, papel amassado, ruído forte, fita adesiva.',
    geometry: 'Faixas tortas, carimbo, moldura quebrada.',
    use: 'Tatuagem, piercing, barbearia, flash day.',
    fonts: ['tattoo_gothic', 'impact_condensed', 'street_marker'],
    layouts: [
      'foto escura sangrando com título enorme na vertical da esquerda',
      'título condensado ocupando o topo inteiro, detalhe da mão abaixo',
      'colagem de foto recortada sobre fundo de papel com faixa torta',
    ],
  },
  conceptual_campaign: {
    id: 'conceptual_campaign',
    label: 'Conceito criativo',
    composition: 'Uma ideia visual (metáfora, escala inesperada, moldura) conta a mensagem.',
    typography: 'Título curto, subordinado à imagem.',
    photography: 'Cena dirigida, objeto surpreendente, luz cinematográfica.',
    texture: 'Fotográfica.',
    geometry: 'Janela, espelho, recorte como portal.',
    use: 'Institucional, lançamento, posicionamento.',
    fonts: ['luxury_serif', 'modern_clean', 'tall_poster'],
    layouts: [
      'objeto-conceito ao centro, texto curto na base',
      'cena dividida em duas escalas com título no vazio',
      'pessoa emoldurada por um recorte, título no topo',
    ],
  },
}
