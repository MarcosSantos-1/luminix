/**
 * Páginas de destino para anúncios (Instagram/Facebook), uma por público.
 * Cada item vira uma rota em /para/<slug>. Para criar uma nova, adicione um item aqui.
 */

type AdImage = {
  src: string
  alt: string
  width: number
  height: number
  position?: string
  /** Recorte "saindo do cartão": a cabeça passa por cima da borda, sem moldura cortando. */
  pop?: boolean
}

/** Ícone de cada dor (o mapa para os ícones fica na página). */
export type AdPainIcon = 'chat' | 'calendar' | 'money' | 'package' | 'file' | 'stock' | 'phone'

type AdPillar = { title: string; text: string }

export type AdPage = {
  slug: string
  /** 'graphite' deixa a página escura (usada em tatuagem). */
  theme?: 'graphite'
  metaTitle: string
  metaDescription: string
  kicker: string
  title: string
  titleMark: string
  lead: string
  hero: AdImage
  chips: { label: string; text: string }[]
  /** A rotina que dói (riscada) e o que muda com o Luminix. */
  pains: { icon: AdPainIcon; pain: string; fix: string }[]
  /**
   * Os 3 pilares, na ordem: agendamento, dinheiro (sinal/lembrete/pacotes) e marketing com IA.
   * O terceiro ganha a etiqueta "Em breve" enquanto AI_FEATURES_LIVE for false.
   */
  pillars: [AdPillar, AdPillar, AdPillar]
  band: { title: string; text: string; points: string[]; image: AdImage }
  faq: { question: string; answer: string }[]
}

const closeUp = { width: 1000, height: 908 }
const square = { width: 1000, height: 1000 }

const noCard = {
  question: 'Preciso de cartão para testar?',
  answer:
    'Não. Você usa tudo por 12 dias e, se continuar, paga R$ 99,90 por mês no Pix ou no cartão.',
}

export const adPages: AdPage[] = [
  {
    slug: 'seu-espaco',
    metaTitle: 'Agenda cheia, sem viver no WhatsApp',
    metaDescription:
      'Suas clientes agendam e pagam o sinal sozinhas, pelo seu site e pelo WhatsApp. Financeiro, estoque e marketing no mesmo lugar. 12 dias grátis, sem cartão.',
    kicker: 'Para studios, salões, espaços e clínicas',
    title: 'Agenda cheia,',
    titleMark: 'sem viver no WhatsApp.',
    lead: 'Suas clientes agendam e pagam o sinal sozinhas, pelo seu site e pelo WhatsApp. O Luminix confirma, lembra e organiza o caixa enquanto você atende.',
    hero: {
      src: '/landing/hero.webp',
      alt: 'Profissional de estética sorrindo em sua clínica',
      width: 1392,
      height: 1130,
      position: '42% 0',
    },
    chips: [
      { label: 'Novo agendamento', text: 'Pelo site · amanhã, 14h' },
      { label: 'Sinal recebido', text: 'R$ 40,00 no Pix' },
    ],
    pains: [
      {
        icon: 'chat',
        pain: 'Respondendo WhatsApp até meia-noite',
        fix: 'As clientes agendam sozinhas, a qualquer hora.',
      },
      {
        icon: 'calendar',
        pain: 'Cliente que marca e não aparece',
        fix: 'Sinal no Pix ou no cartão, lembrete e confirmação automáticos.',
      },
      {
        icon: 'money',
        pain: 'Fim do mês sem saber quanto sobrou',
        fix: 'Caixa, comissões e estoque fechando sozinhos.',
      },
    ],
    pillars: [
      {
        title: 'Agendamento 24 horas',
        text: 'Site próprio com serviços, valores e horários livres. A cliente agenda sem esperar você responder.',
      },
      {
        title: 'Horário marcado é horário pago',
        text: 'Sinal, lembrete e confirmação automáticos. Pacotes e promoções trazem a cliente de volta.',
      },
      {
        title: 'Marketing com IA',
        text: 'Artes, calendário e legendas com a cara do seu espaço. Você aprova e publica no Instagram.',
      },
    ],
    band: {
      title: 'Mais tempo para atender.',
      text: 'O Luminix cuida da parte chata — agenda, cobrança, lembretes e caixa — para você cuidar de quem está na sua frente.',
      points: [
        'Agenda de toda a equipe',
        'Ficha, anamnese e histórico de cada cliente',
        'Financeiro, comissões e estoque',
        'Site próprio com agendamento',
      ],
      image: {
        src: '/landing/foto-massagem.webp',
        alt: 'Massoterapeuta sorrindo ao lado da maca',
        width: 1000,
        height: 667,
      },
    },
    faq: [
      {
        question: 'Serve para o meu tipo de negócio?',
        answer:
          'Se você atende com hora marcada, serve. Serviços, equipe e horários são configurados do seu jeito.',
      },
      {
        question: 'As clientes conseguem agendar sem falar comigo?',
        answer:
          'Sim. Seu espaço ganha um site com serviços, valores e horários livres. A cliente agenda e, se você quiser, já paga o sinal. Você só recebe o aviso.',
      },
      noCard,
    ],
  },
  {
    slug: 'tatuagem',
    theme: 'graphite',
    metaTitle: 'Gestão para studios de tatuagem',
    metaDescription:
      'Orçamento, agenda por artista e sinal no Pix sem passar o dia no direct. 12 dias grátis, sem cartão.',
    kicker: 'Para studios de tatuagem e piercing',
    title: 'Tatue mais.',
    titleMark: 'Responda menos.',
    lead: 'Orçamento, agenda por artista e sinal no Pix sem passar o dia no direct e no WhatsApp. O Luminix organiza o studio enquanto você tatua.',
    hero: {
      src: '/landing/studio-pop.webp',
      alt: 'Tatuador de braços cruzados em seu estúdio',
      width: 900,
      height: 839,
      pop: true,
    },
    chips: [
      { label: 'Sinal recebido', text: 'R$ 150,00 · sessão de sábado' },
      { label: 'Agenda', text: '3 artistas · 7 sessões' },
    ],
    pains: [
      {
        icon: 'chat',
        pain: 'Orçamento perdido no meio do direct',
        fix: 'Cliente, referência e histórico guardados na mesma ficha.',
      },
      {
        icon: 'calendar',
        pain: 'Sessão longa reservada e cliente que some',
        fix: 'Horário garantido só com o sinal pago no Pix ou no cartão.',
      },
      {
        icon: 'money',
        pain: 'Sem saber quanto cada artista rendeu',
        fix: 'Comissões e financeiro do studio fechados sem planilha.',
      },
    ],
    pillars: [
      {
        title: 'Agenda por artista',
        text: 'Cada artista com seus horários e a duração real de cada trabalho. O cliente agenda pelo site do studio.',
      },
      {
        title: 'Sinal garantido',
        text: 'Sessão reservada com sinal pago, lembrete e confirmação automáticos antes do dia.',
      },
      {
        title: 'Flash day com IA',
        text: 'Artes, calendário de flash days e legendas prontas para o Instagram do studio.',
      },
    ],
    band: {
      title: 'Seu portfólio trabalhando por você.',
      text: 'Seus trabalhos organizados no site do studio, prontos para virar post e trazer o próximo cliente.',
      points: [
        'Galeria de trabalhos no site do studio',
        'Fotos de antes e depois organizadas',
        'Calendário de flash days e campanhas',
        'Estoque de tintas e descartáveis',
      ],
      image: {
        src: '/landing/tattoo.webp',
        alt: 'Tatuadora trabalhando em um braço',
        ...closeUp,
      },
    },
    faq: [
      {
        question: 'Funciona para studio com vários artistas?',
        answer: 'Sim. Cada artista tem sua agenda, seus horários e seu acesso.',
      },
      {
        question: 'Dá para cobrar sinal?',
        answer:
          'Sim. O cliente paga o sinal no Pix ou no cartão ao agendar, e o valor aparece no financeiro do studio.',
      },
      noCard,
    ],
  },
  {
    slug: 'estetica',
    metaTitle: 'Gestão para clínicas de estética e massoterapia',
    metaDescription:
      'Agendamento pelo site, pacotes de sessões, anamnese e financeiro para estética, massoterapia e quiropraxia. 12 dias grátis, sem cartão.',
    kicker: 'Para estética, massoterapia e quiropraxia',
    title: 'Você cuida das pessoas.',
    titleMark: 'O Luminix cuida da agenda.',
    lead: 'Clientes agendam pelo seu site, pacotes de sessões se controlam sozinhos e as fichas ficam em ordem — sem parar o atendimento para responder mensagem.',
    hero: {
      src: '/landing/clinica-pop.webp',
      alt: 'Esteticista de jaleco branco em uma clínica',
      width: 900,
      height: 820,
      pop: true,
    },
    chips: [
      { label: 'Pacote', text: 'Sessão 4 de 10 · drenagem' },
      { label: 'Presença confirmada', text: 'Camila · hoje, 10h30' },
    ],
    pains: [
      {
        icon: 'chat',
        pain: 'Atendimento interrompido para responder mensagem',
        fix: 'Agendamento pelo seu site e pelo WhatsApp, 24 horas.',
      },
      {
        icon: 'package',
        pain: 'Pacote vendido e sessão esquecida',
        fix: 'Saiba quantas sessões faltam e quanto já entrou.',
      },
      {
        icon: 'file',
        pain: 'Ficha no papel, foto no rolo da câmera',
        fix: 'Anamnese, histórico e antes e depois na mesma ficha.',
      },
    ],
    pillars: [
      {
        title: 'Agenda sem conflito',
        text: 'Salas e aparelhos reservados junto com o horário: nada de duas clientes na mesma maca.',
      },
      {
        title: 'Pacotes e sinal',
        text: 'Pacotes de sessões, sinal no Pix ou no cartão e lembretes automáticos.',
      },
      {
        title: 'Campanhas com IA',
        text: 'Artes e legendas dos seus tratamentos prontas para o Instagram da clínica.',
      },
    ],
    band: {
      title: 'Clientes que voltam.',
      text: 'Relacionamento em dia sem você precisar lembrar de tudo.',
      points: [
        'Lembrete e confirmação de presença',
        'Promoções com prazo e pacotes',
        'Fotos de evolução no site do espaço',
        'Relatório de quem sumiu e quem voltou',
      ],
      image: {
        src: '/landing/foto-estetica.webp',
        alt: 'Esteticista aplicando tratamento facial em uma cliente',
        ...square,
      },
    },
    faq: [
      {
        question: 'Atendo sozinha. Vale a pena?',
        answer:
          'Vale. Sozinha é quando mais pesa responder mensagem. O sistema funciona igual para uma profissional ou para uma equipe.',
      },
      {
        question: 'Tem ficha de anamnese?',
        answer:
          'Tem. A anamnese é digital, por níveis, e fica no histórico da cliente junto com as fotos de evolução.',
      },
      noCard,
    ],
  },
  {
    slug: 'cabeleireiras',
    metaTitle: 'Gestão para cabeleireiras e salões',
    metaDescription:
      'Clientes agendando sozinhas com cada profissional, comissão calculada e estoque em dia. 12 dias grátis, sem cartão.',
    kicker: 'Para cabeleireiras e salões',
    title: 'Cadeira cheia,',
    titleMark: 'cabeça leve.',
    lead: 'Clientes agendando sozinhas com cada profissional, comissão calculada e estoque avisando antes de faltar — sem planilha e sem mil mensagens.',
    hero: {
      src: '/landing/salao-pop.webp',
      alt: 'Cabeleireira sorrindo em um salão com espelhos iluminados',
      width: 900,
      height: 844,
      pop: true,
    },
    chips: [
      { label: '14:00', text: 'Mechas + corte · 3h' },
      { label: 'Comissão', text: 'Semana fechada' },
    ],
    pains: [
      {
        icon: 'chat',
        pain: 'Recepção virando central de WhatsApp',
        fix: 'Cada cliente agenda direto com a profissional, pelo site.',
      },
      {
        icon: 'money',
        pain: 'Discussão sobre comissão no fim da semana',
        fix: 'O sistema calcula quanto cada uma produziu.',
      },
      {
        icon: 'stock',
        pain: 'Coloração que acaba no meio do dia',
        fix: 'Estoque avisando antes de o produto acabar.',
      },
    ],
    pillars: [
      {
        title: 'Agenda da equipe',
        text: 'Cada profissional com seus horários, e serviços longos como mechas ocupando o tempo certo.',
      },
      {
        title: 'Sinal e lembrete',
        text: 'Química e mechas reservadas com sinal no Pix ou no cartão, com lembrete antes do horário.',
      },
      {
        title: 'Posts com IA',
        text: 'Antes e depois e promoções viram posts prontos para o Instagram do salão.',
      },
    ],
    band: {
      title: 'Seu salão sempre lembrado.',
      text: 'Ferramentas para trazer a cliente de volta antes que a raiz apareça.',
      points: [
        'Promoções e pacotes com prazo',
        'Fotos de antes e depois organizadas',
        'Site do salão com agendamento',
        'Calendário de campanhas',
      ],
      image: {
        src: '/landing/foto-salao.webp',
        alt: 'Cabeleireira atendendo uma cliente sorridente no salão',
        ...square,
      },
    },
    faq: [
      {
        question: 'Funciona para quem aluga cadeira?',
        answer: 'Sim. Cada profissional tem agenda e acesso próprios dentro do mesmo salão.',
      },
      {
        question: 'Controla serviços longos, como mechas?',
        answer: 'Sim. Cada serviço tem sua duração e ocupa o tempo certo na agenda.',
      },
      noCard,
    ],
  },
  {
    slug: 'manicures',
    metaTitle: 'Gestão para manicures e nail designers',
    metaDescription:
      'Suas clientes marcam pelo seu link e você só confere o aviso. Agenda, financeiro e divulgação no celular. 12 dias grátis, sem cartão.',
    kicker: 'Para manicures e nail designers',
    title: 'Mãos ocupadas?',
    titleMark: 'A agenda se resolve sozinha.',
    lead: 'Suas clientes marcam esmaltação, alongamento e manutenção pelo seu link — e você só confere o aviso entre uma cliente e outra.',
    hero: {
      src: '/landing/manicure-pop.webp',
      alt: 'Manicure sorrindo em seu espaço de atendimento',
      width: 900,
      height: 841,
      pop: true,
    },
    chips: [
      { label: 'Manutenção', text: '5 clientes na hora de voltar' },
      { label: 'Novo agendamento', text: 'Alongamento · sexta, 9h' },
    ],
    pains: [
      {
        icon: 'phone',
        pain: 'Celular tocando enquanto você faz a unha',
        fix: 'Agendamento pelo seu link, a qualquer hora.',
      },
      {
        icon: 'calendar',
        pain: 'Cliente que some na hora da manutenção',
        fix: 'Saiba quem está na hora de voltar e mande o lembrete.',
      },
      {
        icon: 'money',
        pain: 'Caderninho para saber quanto entrou',
        fix: 'Financeiro simples, direto no celular.',
      },
    ],
    pillars: [
      {
        title: 'Seu link de agendamento',
        text: 'Serviços, valores e horários livres numa página com as fotos do seu trabalho.',
      },
      {
        title: 'Sinal e lembrete',
        text: 'Alongamento reservado com sinal no Pix ou no cartão, com lembrete antes do horário.',
      },
      {
        title: 'Posts com IA',
        text: 'Suas melhores unhas viram posts e legendas prontos para publicar.',
      },
    ],
    band: {
      title: 'Seu trabalho merece vitrine.',
      text: 'Suas melhores unhas organizadas e prontas para virar post.',
      points: [
        'Galeria de fotos no seu site',
        'Promoções e pacotes com prazo',
        'Calendário de campanhas',
        'Página própria com seus serviços',
      ],
      image: {
        src: '/landing/unhas.webp',
        alt: 'Manicure finalizando unhas em tom rosé',
        ...closeUp,
      },
    },
    faq: [
      {
        question: 'Atendo sozinha, em casa. Serve?',
        answer: 'Serve. Você não precisa ter salão nem equipe para usar.',
      },
      {
        question: 'É difícil de mexer?',
        answer: 'Não. O cadastro é guiado e você usa tudo pelo celular.',
      },
      noCard,
    ],
  },
]

export function findAdPage(slug: string): AdPage | undefined {
  return adPages.find((page) => page.slug === slug)
}
