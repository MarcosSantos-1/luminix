'use client'

import { Button } from '@heroui/react'
import { ArrowLeft, ArrowRight, Check, Hand, Minimize2, Sparkles, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ManagerSectionId } from './demo-data'
import type { ManagerSettingsSection } from './manager-settings-nav'
import { setTourMode } from '@/lib/tour-mode'
import './manager-tour.css'

/**
 * Where a point of the tour lives on screen. The first visible match wins:
 * `spot` (data-manager-spotlight key), then CSS `selectors`, then a button or link whose label
 * starts with `label`. Without any match the balloon points at the section title.
 */
type Target = { spot?: string; selectors?: string[]; label?: string }

type TourPoint = Target & {
  title: string
  text: string
  /** "Faça agora": the tour waits for a tap on the highlighted control. */
  task?: string
  /** The task cannot be skipped (unless the control is not on screen, e.g. no client yet). */
  required?: boolean
  /** Shown after the task is done. */
  done?: string
  /** Shown in the pill while the window opened by the task is on screen. */
  whileOpen?: string
  /** Shown instead of `text` when the control is not on screen. */
  fallback?: string
  /** Only on a large screen (the control does not exist on a phone). */
  desktop?: boolean
  /** The task opens another page (the site editor): the tour continues there. */
  handoff?: boolean
}

export type ManagerTourStep = {
  section: ManagerSectionId
  settings?: ManagerSettingsSection
  label: string
  /** "essencial" steps fill the agenda; "depois" ones can wait for a calmer day. */
  kind: 'essencial' | 'depois'
  points: TourPoint[]
}

const nav = (label: string): Target => ({
  selectors: [
    `.manager-nav-item[aria-label="${label}"]`,
    `.mnav-tab[aria-label="${label}"]`,
    `[data-mnav="${label}"]`,
  ],
  label,
})

/** Label of the step whose task opens the site editor; the panel tour resumes after it. */
const EDITOR_STEP = 'Site'

/**
 * Ordered by what fills the agenda first: what is sold, when, where clients book, who they are.
 * Each step shows several points of the screen and, where it matters, asks for one real tap.
 */
const steps: readonly ManagerTourStep[] = [
  {
    section: 'inicio',
    label: 'Início',
    kind: 'essencial',
    points: [
      {
        spot: 'section-heading',
        title: 'Este é o seu Início',
        text: 'Toda vez que abrir o Luminix você cai aqui: os atendimentos do dia, quem está chegando e o que precisa de atenção.',
      },
      {
        spot: 'first-steps',
        title: 'Sua lista de primeiros passos',
        text: 'Este balão acompanha você em qualquer tela até o espaço ficar pronto. Cada item se marca sozinho quando você faz. Vamos passar pelos principais agora.',
      },
      {
        selectors: [
          '.manager-create-trigger',
          '.mnav-create-trigger',
          '[aria-controls="mnav-create"]',
        ],
        title: 'Criar rápido, de qualquer lugar',
        text: 'O botão + cria um agendamento, uma cliente ou um serviço sem sair da tela em que você está.',
        task: 'Toque no botão + para ver o que dá para criar.',
        required: true,
        whileOpen: 'Estas são as criações rápidas. Feche para continuar o tour.',
        done: 'Isso! Agendamento, cliente, serviço: tudo a um toque, de qualquer tela.',
      },
    ],
  },
  {
    section: 'servicos',
    label: 'Serviços',
    kind: 'essencial',
    points: [
      {
        ...nav('Serviços'),
        title: 'Serviços ficam aqui no menu',
        text: 'Tudo o que as clientes veem no site e na agenda sai daqui: nome, preço, duração e quem atende. Os serviços do cadastro já vieram para cá.',
      },
      {
        label: 'Novo serviço',
        title: 'Cadastrar é um passo a passo',
        text: 'O cadastro vai em etapas: o que é, preço, duração e quem atende. Dá para começar por uma sugestão pronta.',
        task: 'Toque em Novo serviço para ver como funciona. Pode fechar sem salvar.',
        whileOpen: 'Veja as etapas do cadastro. Pode fechar sem salvar.',
        done: 'Isso! Sempre que quiser vender algo novo, é por aí.',
      },
      {
        selectors: ['.svc-edit'],
        title: 'Editar um serviço',
        text: 'Em cada card, Editar muda preço, duração, descrição, quem atende e os produtos usados. Mudou aqui, mudou no site na hora.',
        fallback:
          'Quando tiver serviços, cada card terá o botão Editar para mudar preço, duração, descrição e quem atende.',
      },
      {
        selectors: ['.svc-export', '.svc-mobile-export'],
        title: 'Tabela de preços pronta',
        text: 'Gera sua tabela de preços sempre atualizada: PDF caprichado, planilha do Excel ou texto pronto para colar no WhatsApp. Perfeita para quando perguntarem “quanto custa?”.',
      },
      {
        selectors: ['[data-tour-tab="packages"]'],
        label: 'Pacotes',
        title: 'Pacotes: venda antes de atender',
        text: 'Uma das partes mais importantes do Luminix. Com pacotes você vende várias sessões ou um combo de uma vez, recebe adiantado e a cliente volta até terminar.',
        task: 'Toque na aba Pacotes.',
        required: true,
        done: 'Aqui ficam seus pacotes e combos. Veja como funcionam no próximo passo.',
      },
      {
        selectors: ['.biz-tab-intro'],
        title: 'Como os pacotes funcionam',
        text: 'Monte um combo de tratamentos diferentes ou várias sessões do mesmo, com preço fechado e validade. O card mostra quanto sai mais barato que avulso. Registre a venda e as sessões aparecem na ficha da cliente; ao agendar, o Luminix já oferece a próxima sessão.',
      },
      {
        selectors: ['[data-tour-tab="equipment"]'],
        label: 'Aparelhos alugados',
        title: 'Aparelhos alugados',
        text: 'Aluga laser, ultrassom ou outro aparelho por dia? Cadastre aqui e ligue aos serviços que usam ele.',
        task: 'Toque em Aparelhos alugados.',
        done: 'Programe os dias de locação: nesses dias a agenda reserva os horários para os tratamentos do aparelho, e o custo pode entrar no financeiro.',
      },
    ],
  },
  {
    section: 'agenda',
    label: 'Agenda',
    kind: 'essencial',
    points: [
      {
        ...nav('Agenda'),
        title: 'Sua agenda',
        text: 'A semana inteira em uma tela. Os agendamentos feitos pelo site aparecem aqui sozinhos, e você recebe um aviso.',
      },
      {
        label: 'Novo agendamento',
        title: 'Marcar um horário',
        text: 'Para quem chama no WhatsApp ou no balcão: escolha a cliente, o serviço e um horário livre.',
        task: 'Toque em Novo agendamento e veja o passo a passo. No tour nada é marcado de verdade.',
        required: true,
        whileOpen: 'Cliente, serviço, dia e horário. Feche a janela quando terminar de olhar.',
        done: 'É assim, em poucos toques. Os agendamentos feitos pelo site também caem aqui sozinhos.',
      },
      {
        spot: 'schedule',
        title: 'Seus horários de atendimento',
        task: 'Toque em Horários e confira se o expediente e as pausas estão certos.',
        text: 'Em Horários você muda o expediente da semana, as pausas e os períodos fechados, como férias.',
        whileOpen: 'Confira o expediente e as pausas. Feche a janela para continuar.',
        done: 'Ótimo. Agora veja como o Luminix cuida dos feriados.',
      },
      {
        selectors: ['.hp', '.ag-day-holiday', '.dc-list'],
        title: 'Feriados no automático',
        text: 'O Luminix já conhece os feriados nacionais, do seu estado e da sua cidade. Quando um estiver chegando, aparece um aviso aqui na agenda para você dizer se abre, fecha ou abre em outro horário.',
      },
      {
        selectors: ['.ag-day-add'],
        title: 'Cada dia pode ser diferente',
        text: 'Abrir mais tarde numa sexta, fechar uma segunda, atender num domingo: a engrenagem ⚙️ de cada dia muda só aquele dia, sem mexer no resto da semana.',
        task: 'Toque na engrenagem ⚙️ de um dia e teste. No tour nada é salvo.',
        required: true,
        whileOpen: 'Teste à vontade: mude o horário ou feche o dia. Nada será salvo.',
        done: 'Pronto. Os dias configurados ficam marcados na agenda e na lista de dias especiais.',
      },
      {
        selectors: ['.manager-view-switch'],
        desktop: true,
        title: 'A visão do mês',
        text: 'No computador dá para ver o mês inteiro: os dias mais cheios ficam mais fortes, com feriados e dias configurados marcados.',
        task: 'Toque em Mês.',
        done: 'No mês, toque num dia para ver os atendimentos, agendar ou configurar aquele dia.',
      },
    ],
  },
  {
    section: 'configuracoes',
    settings: 'vitrine',
    label: EDITOR_STEP,
    kind: 'essencial',
    points: [
      {
        spot: 'settings-vitrine',
        title: 'Seu site e o link de agendamento',
        text: 'Aqui você coloca o site no ar, escolhe o endereço e personaliza cores e fotos. Pelo link as clientes agendam sozinhas, a qualquer hora.',
      },
      {
        selectors: ['.site-edit-cta:not(.cae-cta)'],
        title: 'Vamos ao editor do site',
        text: 'O site é editado ao vivo: você muda e vê o resultado na hora, antes de publicar.',
        task: 'Toque em Editar site público. O tour continua lá.',
        required: true,
        handoff: true,
      },
    ],
  },
  {
    section: 'clientes',
    label: 'Clientes',
    kind: 'essencial',
    points: [
      {
        ...nav('Clientes'),
        title: 'Suas clientes em um só lugar',
        text: 'Quem agenda pelo site entra aqui sozinha, com telefone, histórico e fichas.',
      },
      {
        spot: 'add-client',
        label: 'Adicionar cliente',
        title: 'Traga quem você já atende',
        text: 'As clientes que você já atende entram com nome e telefone. O histórico vai se formando sozinho a cada atendimento.',
        task: 'Toque em Adicionar cliente para ver o cadastro. Pode fechar sem salvar.',
        whileOpen: 'Nome e telefone já bastam. Pode fechar sem salvar.',
        done: 'Perfeito. Com as clientes cadastradas, agendar leva poucos toques.',
      },
      {
        selectors: ['.cli-card'],
        title: 'A ficha completa da cliente',
        text: 'Cada card abre a ficha da cliente: atendimentos, pacotes, anamnese, fotos de antes e depois e quanto ela já gastou.',
        task: 'Toque no card de uma cliente para abrir a ficha.',
        required: true,
        whileOpen: 'Esta é a ficha: veja as abas Resumo, Dados e Histórico. Feche quando terminar.',
        done: 'Tudo da cliente num lugar só, para atender sabendo o histórico dela.',
        fallback:
          'Assim que tiver a primeira cliente, toque no card dela para abrir a ficha completa: atendimentos, pacotes, anamnese e fotos.',
      },
    ],
  },
  {
    section: 'financeiro',
    label: 'Financeiro',
    kind: 'depois',
    points: [
      {
        ...nav('Financeiro'),
        title: 'Financeiro',
        text: 'Cada atendimento concluído vira entrada sozinho. Aqui você acompanha o mês inteiro.',
      },
      {
        selectors: ['.kpi-grid'],
        title: 'Resumo do mês',
        text: 'Entradas, saídas e o que sobra no mês, num relance. As setas no topo voltam para os meses anteriores.',
      },
      {
        selectors: ['.biz-month-actions'],
        title: 'Lançar entradas e saídas',
        text: 'Venda de produto, conta de luz, aluguel: lance aqui o que não veio de um atendimento. As contas fixas podem ficar programadas para lembrar todo mês.',
      },
    ],
  },
  {
    section: 'marketing',
    label: 'Marketing',
    kind: 'depois',
    points: [
      {
        ...nav('Marketing'),
        title: 'Marketing',
        text: 'Ideias de post, calendário, artes prontas e promoções para encher a agenda nos dias mais vazios.',
      },
      {
        selectors: ['.mk-tabs'],
        title: 'Tudo separado por abas',
        text: 'Hoje traz a semana, a criação com IA e as artes prontas; Calendário as datas do mês, Campanhas seus descontos e Marca as cores e o jeito de falar do seu espaço.',
      },
      {
        selectors: ['.mk-today-list', '.mk-ideas-bank'],
        title: 'Comece pelo Hoje',
        text: 'Toda vez que abrir, tem sugestão pronta de post ou story, com legenda. É só copiar e postar.',
      },
    ],
  },
  {
    section: 'midia',
    label: 'Mídia',
    kind: 'depois',
    points: [
      {
        ...nav('Mídia'),
        title: 'Mídia',
        text: 'Suas fotos em um só lugar: as do espaço, as dos serviços e o antes e depois de cada cliente, sem lotar o celular.',
      },
      {
        selectors: ['.media-folders', '.media-explorer'],
        title: 'Organizado em pastas',
        text: 'Separe por pastas, como espaço, trabalhos e antes e depois. As fotos de cada cliente também aparecem na ficha dela.',
      },
      {
        selectors: ['.media-upload'],
        title: 'Enviar fotos',
        text: 'Envie do celular ou do computador. Tudo fica privado, só a sua equipe vê, até você escolher usar uma foto no site.',
      },
    ],
  },
  {
    section: 'inicio',
    label: 'Mais no menu',
    kind: 'depois',
    points: [
      {
        ...nav('Estoque'),
        title: 'Estoque',
        text: 'Produtos e materiais, com aviso quando algo estiver acabando.',
      },
      {
        ...nav('Relatórios'),
        title: 'Relatórios',
        text: 'Os números do espaço: serviços que mais vendem, clientes que mais voltam e como o mês está indo.',
      },
    ],
  },
  {
    section: 'inicio',
    label: 'Fim',
    kind: 'essencial',
    points: [
      {
        selectors: ['.manager-support a', '[aria-label="Suporte: perguntar no WhatsApp"]'],
        title: 'Ficou alguma dúvida?',
        text: 'O suporte fica sempre aqui, com uma pessoa de verdade do outro lado do WhatsApp.',
      },
      {
        spot: 'first-steps',
        title: 'Agora é com você',
        text: 'Siga a lista de primeiros passos no seu ritmo. Ela fica aqui até tudo estar pronto, e o tour pode ser refeito por ela quando quiser.',
      },
    ],
  },
]

/** Same balloon, inside the site editor (/c/[id]/vitrine). */
export const editorTourSteps: readonly ManagerTourStep[] = [
  {
    section: 'configuracoes',
    label: 'Editor do site',
    kind: 'essencial',
    points: [
      {
        selectors: ['.se-title'],
        title: 'Este é o editor do seu site',
        text: 'Tudo o que as clientes veem no seu site sai daqui. A prévia mostra o site como elas veem; o painel tem tudo o que dá para mudar.',
      },
      {
        selectors: ['.se-frame-wrap'],
        title: 'Prévia ao vivo',
        text: 'Clique em qualquer parte do site, como a capa ou os serviços, e o painel abre direto naquela parte.',
      },
      {
        selectors: ['.se-tabs'],
        title: 'As partes do site',
        text: 'Estilo (formato, cores e fontes), Capa (foto e frase de abertura), Informações (endereço, contato e horários), Serviços (destaques e fotos) e Galeria.',
      },
      {
        selectors: ['.se-themes'],
        title: 'Agora é com você',
        text: 'Troque a cor do site e veja a prévia mudar na hora.',
        task: 'Toque em uma das cores.',
        required: true,
        done: 'Viu? A prévia mudou. Se gostar, salve; se não, toque em Desfazer.',
      },
      {
        selectors: ['.se-device'],
        desktop: true,
        title: 'Computador ou celular',
        text: 'Veja como fica no celular, onde a maioria das clientes abre o link.',
        task: 'Toque no ícone do celular.',
      },
      {
        selectors: ['.se-save'],
        title: 'Salvar publica na hora',
        text: 'Nada vai para o site antes de você tocar em Salvar. Depois de publicar, mande o link no WhatsApp e coloque na bio do Instagram: as clientes agendam sozinhas, a qualquer hora.',
      },
      {
        selectors: ['.se-back'],
        title: 'De volta ao painel',
        text: 'O tour continua no painel. Se mudou algo que quer manter, toque em Salvar antes; o que não for salvo fica como estava.',
      },
    ],
  },
]

export const firstManagerTourStep = steps[0]

/** Steps this person can see: settings only for who manages them, sections by access level. */
export function managerTourSteps(canManageSettings: boolean, sections?: string[]) {
  return steps.filter(
    ({ section }) =>
      (canManageSettings || section !== 'configuracoes') &&
      (!sections || sections.includes(section)),
  )
}

/** Points meant for a large screen are left out on a phone; empty steps disappear. */
function forScreen(list: readonly ManagerTourStep[]) {
  const large = window.matchMedia('(min-width: 900px)').matches
  return list
    .map((step) => ({ ...step, points: step.points.filter((point) => large || !point.desktop) }))
    .filter((step) => step.points.length)
}

const HANDOFF_KEY = 'luminix:tour-handoff'
const HANDOFF_TTL = 30 * 60_000

/** The tour went to the site editor: the panel resumes after `after` when the person is back. */
export function saveTourHandoff(after = EDITOR_STEP) {
  try {
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ after, at: Date.now() }))
  } catch {
    // Private mode without storage: the tour simply does not continue in the editor.
  }
}

/** Reads the pending handoff (the editor shows its part while it exists). */
export function peekTourHandoff(): string | null {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as { after?: string; at?: number }
    if (!value.after || !value.at || Date.now() - value.at > HANDOFF_TTL) {
      sessionStorage.removeItem(HANDOFF_KEY)
      return null
    }
    return value.after
  } catch {
    return null
  }
}

export function clearTourHandoff() {
  try {
    sessionStorage.removeItem(HANDOFF_KEY)
  } catch {
    // Nothing to clear.
  }
}

/** Back on the panel: returns where to resume and forgets the handoff. */
export function takeTourHandoff() {
  const after = peekTourHandoff()
  clearTourHandoff()
  return after
}

function visible(element: Element) {
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden'
}

function findTarget(target: Target): HTMLElement | null {
  const pick = (list: Iterable<Element>) =>
    (Array.from(list).find((element) => !element.closest('.mt-pop') && visible(element)) as
      HTMLElement | undefined) ?? null
  if (target.spot) {
    const found = pick(
      document.querySelectorAll(`[data-manager-spotlight="${CSS.escape(target.spot)}"]`),
    )
    if (found) return found
  }
  for (const selector of target.selectors ?? []) {
    const found = pick(document.querySelectorAll(selector))
    if (found) return found
  }
  if (target.label) {
    const wanted = target.label.toLocaleLowerCase('pt-BR')
    const found = pick(
      Array.from(document.querySelectorAll('button, a, [role="tab"], [role="button"]')).filter(
        (element) =>
          (element.getAttribute('aria-label') ?? element.textContent ?? '')
            .trim()
            .toLocaleLowerCase('pt-BR')
            .startsWith(wanted),
      ),
    )
    if (found) return found
  }
  return null
}

/** A modal of the panel is open (the tour steps aside while the person uses it). */
function dialogOpen() {
  return Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some(
    (element) => !element.closest('.mt-pop') && visible(element),
  )
}

type Box = { top: number; left: number; width: number; height: number }

type Side = 'top' | 'bottom' | 'right'

const clamp = (value: number, max: number) => Math.min(Math.max(12, value), Math.max(12, max))

/** Balloon beside the control with room for the arrow between the two; no control, no arrow. */
function placeBalloon(box: Box | null, width: number, height: number) {
  const view = { width: window.innerWidth, height: window.innerHeight }
  const phone = view.width < 700
  const size = phone ? 48 : 76
  // Nothing to point at (the intro of a screen): out of the way, the page stays readable.
  if (!box)
    return {
      top: clamp(view.height - height - 24, view.height - height - 12),
      left: clamp(view.width - width - 24, view.width - width - 12),
      dockTop: false,
      arrow: null,
    }
  const gap = size + 8
  const centerX = box.left + box.width / 2
  const centerY = box.top + box.height / 2
  // The side menu: balloon to the right of the item.
  const right = !phone && box.left < 280 && box.width < 320 && box.height < 120
  const dockTop = phone && centerY > view.height * 0.5
  const roomBelow = view.height - box.top - box.height
  let side: Side = right
    ? 'right'
    : roomBelow >= height + gap || box.top < height + gap
      ? 'bottom'
      : 'top'
  // On a phone the balloon is docked: the arrow only says which control it is about.
  if (phone) side = dockTop ? 'top' : 'bottom'
  const fits =
    side === 'right' ? true : side === 'bottom' ? roomBelow >= size + 4 : box.top >= size + 4
  const arrow = fits
    ? {
        side,
        top:
          side === 'right'
            ? centerY - size / 2
            : side === 'bottom'
              ? box.top + box.height + 2
              : box.top - size - 2,
        left:
          side === 'right'
            ? box.left + box.width + 2
            : Math.min(Math.max(4, centerX - size / 2), view.width - size - 4),
        size,
      }
    : null
  const top =
    side === 'right'
      ? centerY - height / 2
      : side === 'bottom'
        ? box.top + box.height + gap
        : box.top - height - gap
  const left = side === 'right' ? box.left + box.width + gap : centerX - width / 2
  return {
    top: clamp(top, view.height - height - 12),
    left: clamp(left, view.width - width - 12),
    dockTop,
    arrow,
  }
}

/** Measures the control of the point (or the section title) and returns it. */
function measureTarget(
  point: Target,
  setBox: (update: (current: Box | null) => Box | null) => void,
) {
  const exact = findTarget(point)
  const target = exact ?? findTarget({ spot: 'section-heading' })
  if (!target) {
    setBox(() => null)
    return { target: null, exact: false }
  }
  const rect = target.getBoundingClientRect()
  const pad = 6
  const next = {
    top: rect.top - pad,
    left: rect.left - pad,
    width: rect.width + pad * 2,
    height: rect.height + pad * 2,
  }
  setBox((current) =>
    current &&
    Math.abs(current.top - next.top) < 0.5 &&
    Math.abs(current.left - next.left) < 0.5 &&
    Math.abs(current.width - next.width) < 0.5 &&
    Math.abs(current.height - next.height) < 0.5
      ? current
      : next,
  )
  return { target, exact: Boolean(exact) }
}

export function ManagerTour({
  canManageSettings,
  sections,
  steps: ownSteps,
  startAfter,
  finishLabel = 'Concluir',
  onStep,
  onClose,
  onFinish,
}: {
  canManageSettings: boolean
  /** Sections the person can open; steps for other sections are skipped. */
  sections?: string[]
  /** Another set of steps (the site editor has its own). */
  steps?: readonly ManagerTourStep[]
  /** Starts on the step after this label (back from the site editor). */
  startAfter?: string
  /** Label of the last button. */
  finishLabel?: string
  /** Opens the section of the step (the tour itself never blocks the panel). */
  onStep: (step: ManagerTourStep | null) => void
  /** Leaves the tour midway (X or Esc). */
  onClose: () => void
  /** Last step done: the welcome screen comes next. */
  onFinish: () => void
}) {
  // Only mounted after a tap (never on the server), so the screen size can be read here.
  const [available] = useState(() =>
    forScreen(ownSteps ?? managerTourSteps(canManageSettings, sections)),
  )
  const [at, setAt] = useState(() => {
    const after = startAfter ? available.findIndex(({ label }) => label === startAfter) : -1
    return { step: after >= 0 ? Math.min(after + 1, available.length - 1) : 0, point: 0 }
  })
  const [box, setBox] = useState<Box | null>(null)
  const [placement, setPlacement] = useState<ReturnType<typeof placeBalloon>>()
  const [minimized, setMinimized] = useState(false)
  const [paused, setPaused] = useState(false)
  /** The control of this point is on screen (a required task can only wait for what exists). */
  const [found, setFound] = useState(true)
  const [doneTasks, setDoneTasks] = useState<Set<string>>(() => new Set())
  const pop = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const targetRef = useRef<HTMLElement | null>(null)

  const stepIndex = Math.min(at.step, available.length - 1)
  const step = available[stepIndex]
  const point = step.points[Math.min(at.point, step.points.length - 1)]
  const pointKey = `${stepIndex}.${at.point}`
  const taskDone = doneTasks.has(pointKey)
  const lastStep = stepIndex === available.length - 1
  const lastPoint = at.point >= step.points.length - 1
  const totalPoints = available.reduce((sum, item) => sum + item.points.length, 0)
  const pointNumber =
    available.slice(0, stepIndex).reduce((sum, item) => sum + item.points.length, 0) + at.point + 1
  const firstLater = available.findIndex(({ kind }) => kind === 'depois')

  // While the tour is open, windows that change the agenda let people try but save nothing.
  useEffect(() => {
    setTourMode(true)
    return () => setTourMode(false)
  }, [])

  // Back from the site editor: open the section of the step it resumes on.
  useEffect(() => {
    if (at.step > 0) onStep(available[at.step])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on mount
  }, [])

  function go(step: number, point = 0) {
    const next = available[step]
    if (!next) return
    // Still on the panel: the editor was not opened after all, so nothing is pending.
    if (!ownSteps) clearTourHandoff()
    setAt({ step, point })
    setMinimized(false)
    if (step !== stepIndex) onStep(next)
  }

  const forward = () => {
    if (!lastPoint) return go(stepIndex, at.point + 1)
    if (lastStep) return onFinish()
    go(stepIndex + 1)
  }
  const back = () => {
    if (at.point > 0) return go(stepIndex, at.point - 1)
    if (stepIndex > 0) go(stepIndex - 1, available[stepIndex - 1].points.length - 1)
  }

  // New point: bring it into view (once), then follow it on scroll, resize and while the
  // section renders. A slow interval is the safety net for layout shifts: no per-frame work.
  useEffect(() => {
    let tries = 0
    let timer = 0
    let frame = 0
    const measure = () => {
      const { target, exact } = measureTarget(point, setBox)
      targetRef.current = target
      setFound(exact)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const reveal = (element: HTMLElement | null) => {
      if (!element) return
      const rect = element.getBoundingClientRect()
      const roomBelow = window.innerWidth < 700 ? window.innerHeight * 0.55 : window.innerHeight
      if (rect.top < 72 || rect.bottom > roomBelow - 24)
        element.scrollIntoView({ block: 'center', behavior: 'instant' })
    }
    const locate = () => {
      const target = findTarget(point)
      if (!target && tries++ < 20) {
        timer = window.setTimeout(locate, 150)
        return
      }
      reveal(target ?? findTarget({ spot: 'section-heading' }))
      measure()
    }
    locate()
    // Content that loads late (e.g. the holiday notice) can push the control off screen.
    const settle = [700, 1600].map((delay) =>
      window.setTimeout(() => {
        reveal(findTarget(point))
        schedule()
      }, delay),
    )
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    const interval = window.setInterval(() => {
      setPaused(dialogOpen())
      schedule()
    }, 400)
    return () => {
      window.clearTimeout(timer)
      settle.forEach((id) => window.clearTimeout(id))
      window.clearInterval(interval)
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
    }
  }, [point])

  // "Faça agora": a real tap on the highlighted control completes the task. Menus open on
  // pointerdown (the pointerup lands on their overlay), so press start counts; click covers keys.
  useEffect(() => {
    if (!point.task) return
    const onPress = (event: Event) => {
      const target = targetRef.current
      if (!target || !(event.target instanceof Node) || !target.contains(event.target)) return
      // The editor opens on another page: leave a note so the tour continues there.
      if (point.handoff) saveTourHandoff()
      setDoneTasks((current) => (current.has(pointKey) ? current : new Set(current).add(pointKey)))
    }
    document.addEventListener('pointerdown', onPress, true)
    document.addEventListener('click', onPress, true)
    return () => {
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('click', onPress, true)
    }
  }, [point, pointKey])

  // The intro of a screen highlights nothing: the whole page is what is being shown.
  const spotlight = found && point.spot !== 'section-heading' ? box : null

  // Balloon beside the control; on a phone it docks (see CSS).
  useLayoutEffect(() => {
    const balloon = pop.current
    if (!balloon) return
    setPlacement(placeBalloon(spotlight, balloon.offsetWidth, balloon.offsetHeight))
  }, [spotlight, pointKey, taskDone, minimized, paused, found])

  useEffect(() => {
    const frame = requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [pointKey])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dialogOpen()) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // On body, above any window of the panel (their backdrops create their own layers).
  if (minimized || paused)
    return createPortal(
      <div className="mt-pill" data-paused={paused ? '' : undefined} role="status">
        {paused ? (
          <span>
            <Sparkles size={15} aria-hidden />
            {point.whileOpen ? (
              <span className="mt-pill-text">
                <strong>Tour · {point.title}</strong>
                {point.whileOpen}
              </span>
            ) : (
              ' Tour em pausa · feche a janela para continuar'
            )}
          </span>
        ) : (
          <button type="button" onClick={() => setMinimized(false)}>
            <Sparkles size={15} aria-hidden /> Continuar o tour · {pointNumber}/{totalPoints}
          </button>
        )}
      </div>,
      document.body,
    )

  const waiting = Boolean(point.task) && !taskDone && found
  /** A required task holds the tour until it is done (only when its control is on screen). */
  const blocked = waiting && Boolean(point.required)
  const text =
    taskDone && point.done ? point.done : !found && point.fallback ? point.fallback : point.text

  return createPortal(
    <>
      {spotlight ? (
        <div
          className="mt-hole"
          data-task={waiting ? '' : undefined}
          aria-hidden
          style={{
            transform: `translate3d(${spotlight.left}px, ${spotlight.top}px, 0)`,
            width: spotlight.width,
            height: spotlight.height,
          }}
        />
      ) : null}
      {spotlight && placement?.arrow ? (
        <div
          key={pointKey}
          className="mt-arrow"
          data-side={placement.arrow.side}
          aria-hidden
          style={{
            top: placement.arrow.top,
            left: placement.arrow.left,
            width: placement.arrow.size,
            height: placement.arrow.size,
          }}
        >
          {/* Points up; the side of the balloon turns it. */}
          <svg viewBox="0 0 48 48">
            <path d="M24 4 6 24h11v20h14V24h11Z" />
          </svg>
        </div>
      ) : null}
      <div
        ref={pop}
        className="mt-pop"
        data-dock={placement?.dockTop ? 'top' : undefined}
        role="dialog"
        aria-modal="false"
        aria-labelledby="mt-title"
        style={placement ? { top: placement.top, left: placement.left } : { visibility: 'hidden' }}
      >
        <header className="mt-head">
          <p className="mt-kind" data-kind={step.kind}>
            {step.kind === 'essencial' ? 'Essencial' : 'Para explorar depois'} · {step.label}
          </p>
          <button
            type="button"
            className="mt-icon"
            aria-label="Minimizar o tour"
            onClick={() => setMinimized(true)}
          >
            <Minimize2 size={15} aria-hidden />
          </button>
          <button type="button" className="mt-icon" aria-label="Sair do tour" onClick={onClose}>
            <X size={16} aria-hidden />
          </button>
        </header>
        <div key={pointKey} className="mt-body" aria-live="polite" aria-atomic="true">
          <h2 id="mt-title" tabIndex={-1} ref={heading}>
            {point.title}
          </h2>
          <p className="mt-text">{text}</p>
          {point.task && found ? (
            <p className="mt-task" data-done={taskDone ? '' : undefined}>
              {taskDone ? <Check size={16} aria-hidden /> : <Hand size={16} aria-hidden />}
              <span>
                <strong>{taskDone ? 'Feito!' : 'Faça agora'}</strong>
                {taskDone ? null : point.task}
              </span>
            </p>
          ) : null}
        </div>
        <div className="mt-progress" aria-label={`Ponto ${pointNumber} de ${totalPoints}`}>
          {available.map((item, index) => (
            <button
              key={`${item.section}-${item.label}`}
              type="button"
              aria-label={`Ir para ${item.label}`}
              aria-current={index === stepIndex ? 'step' : undefined}
              data-kind={item.kind}
              data-done={index < stepIndex ? '' : undefined}
              onClick={() => go(index)}
            >
              {index === stepIndex
                ? item.points.map((_, inner) => (
                    <i key={inner} data-on={inner <= at.point ? '' : undefined} />
                  ))
                : null}
            </button>
          ))}
        </div>
        <footer className="mt-actions">
          {stepIndex > 0 || at.point > 0 ? (
            <Button size="sm" variant="ghost" onPress={back} aria-label="Voltar">
              <ArrowLeft size={15} aria-hidden />
            </Button>
          ) : null}
          {step.kind === 'depois' && !lastStep ? (
            <Button size="sm" variant="ghost" onPress={() => go(available.length - 1)}>
              Pular extras
            </Button>
          ) : null}
          <span className="mt-count">
            {pointNumber}/{totalPoints}
          </span>
          {blocked ? (
            <span className="mt-wait" role="note">
              <Hand size={14} aria-hidden /> Faça para seguir
            </span>
          ) : (
            <Button size="sm" variant={waiting ? 'ghost' : 'primary'} onPress={forward}>
              {waiting
                ? 'Pular'
                : lastStep && lastPoint
                  ? finishLabel
                  : lastPoint && stepIndex + 1 === firstLater
                    ? 'Ver os extras'
                    : 'Próximo'}{' '}
              <ArrowRight size={15} aria-hidden />
            </Button>
          )}
        </footer>
      </div>
    </>,
    document.body,
  )
}
