'use client'

import { Button } from '@heroui/react'
import { ArrowLeft, ArrowRight, Check, Hand, Minimize2, Sparkles, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ManagerSectionId } from './demo-data'
import type { ManagerSettingsSection } from './manager-settings-nav'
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
  /** "Faça agora": the tour waits for a tap on the highlighted control (it can be skipped). */
  task?: string
  /** Shown after the task is done. */
  done?: string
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
        done: 'Isso! Sempre que quiser vender algo novo, é por aí. Preços e durações você ajusta tocando no serviço.',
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
        spot: 'schedule',
        title: 'Seus horários de atendimento',
        task: 'Toque em Horários e confira se o expediente e as pausas estão certos.',
        text: 'Em Horários você muda o expediente, as pausas e os dias especiais, como feriados e férias.',
        done: 'Ótimo. Se aparecer um aviso de feriado, é só dizer se abre ou fecha naquele dia.',
      },
      {
        label: 'Novo agendamento',
        title: 'Marcar um horário',
        text: 'Para quem chama no WhatsApp ou no balcão: escolha a cliente, o serviço e o horário livre. Pronto.',
      },
    ],
  },
  {
    section: 'configuracoes',
    settings: 'vitrine',
    label: 'Vitrine e site',
    kind: 'essencial',
    points: [
      {
        spot: 'settings-vitrine',
        title: 'Seu site e o link de agendamento',
        text: 'Aqui você coloca o site no ar, escolhe o endereço e personaliza cores e fotos. Pelo link as clientes agendam sozinhas, a qualquer hora.',
      },
      {
        spot: 'section-heading',
        title: 'Depois de publicar, espalhe o link',
        text: 'Mande no WhatsApp, coloque no status e na bio do Instagram. A lista de primeiros passos copia o link para você.',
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
        done: 'Perfeito. Com as clientes cadastradas, agendar leva poucos toques.',
      },
    ],
  },
  {
    section: 'inicio',
    label: 'Mais no menu',
    kind: 'depois',
    points: [
      {
        ...nav('Financeiro'),
        title: 'Financeiro',
        text: 'Cada atendimento concluído vira entrada. Você também lança despesas e vê o que sobra no mês.',
      },
      {
        ...nav('Estoque'),
        title: 'Estoque',
        text: 'Produtos e materiais, com aviso quando algo estiver acabando.',
      },
      {
        ...nav('Marketing'),
        title: 'Marketing',
        text: 'Promoções, pacotes e recados para trazer as clientes de volta. Vale explorar quando a agenda estiver andando.',
      },
      {
        ...nav('Mídia'),
        title: 'Mídia',
        text: 'Suas fotos em um só lugar: as do site, as dos serviços e o antes e depois de cada cliente.',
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

export const firstManagerTourStep = steps[0]

/** Steps this person can see: settings only for who manages them, sections by access level. */
export function managerTourSteps(canManageSettings: boolean, sections?: string[]) {
  return steps.filter(
    ({ section }) =>
      (canManageSettings || section !== 'configuracoes') &&
      (!sections || sections.includes(section)),
  )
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

/** Measures the control of the point (or the section title) and returns it. */
function measureTarget(
  point: Target,
  setBox: (update: (current: Box | null) => Box | null) => void,
) {
  const target = findTarget(point) ?? findTarget({ spot: 'section-heading' })
  if (!target) {
    setBox(() => null)
    return null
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
  return target
}

export function ManagerTour({
  canManageSettings,
  sections,
  onStep,
  onClose,
  onFinish,
}: {
  canManageSettings: boolean
  /** Sections the person can open; steps for other sections are skipped. */
  sections?: string[]
  /** Opens the section of the step (the tour itself never blocks the panel). */
  onStep: (step: ManagerTourStep | null) => void
  /** Leaves the tour midway (X or Esc). */
  onClose: () => void
  /** Last step done: the welcome screen comes next. */
  onFinish: () => void
}) {
  const available = managerTourSteps(canManageSettings, sections)
  const [at, setAt] = useState({ step: 0, point: 0 })
  const [box, setBox] = useState<Box | null>(null)
  const [placement, setPlacement] = useState<{
    top: number
    left: number
    side: 'top' | 'bottom'
    /** Phone: the control is in the lower half (e.g. the checklist balloon), so dock on top. */
    dockTop: boolean
  }>()
  const [minimized, setMinimized] = useState(false)
  const [paused, setPaused] = useState(false)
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

  function go(step: number, point = 0) {
    const next = available[step]
    if (!next) return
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
      targetRef.current = measureTarget(point, setBox)
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const locate = () => {
      const target = findTarget(point)
      if (!target && tries++ < 12) {
        timer = window.setTimeout(locate, 120)
        return
      }
      const element = target ?? findTarget({ spot: 'section-heading' })
      if (element) {
        const rect = element.getBoundingClientRect()
        const roomBelow = window.innerWidth < 700 ? window.innerHeight * 0.55 : window.innerHeight
        if (rect.top < 72 || rect.bottom > roomBelow - 24)
          element.scrollIntoView({ block: 'center', behavior: 'instant' })
      }
      measure()
    }
    locate()
    window.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    const interval = window.setInterval(() => {
      setPaused(dialogOpen())
      schedule()
    }, 400)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(interval)
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
    }
  }, [point])

  // "Faça agora": a real tap on the highlighted control completes the task.
  useEffect(() => {
    if (!point.task) return
    const onPress = (event: PointerEvent) => {
      const target = targetRef.current
      if (target && event.target instanceof Node && target.contains(event.target))
        setDoneTasks((current) => new Set(current).add(pointKey))
    }
    document.addEventListener('pointerup', onPress, true)
    return () => document.removeEventListener('pointerup', onPress, true)
  }, [point.task, pointKey])

  // Balloon beside the control; on a phone it docks at the bottom (see CSS).
  useLayoutEffect(() => {
    const balloon = pop.current
    if (!balloon || !box) return
    const width = balloon.offsetWidth
    const height = balloon.offsetHeight
    const margin = 12
    const below = box.top + box.height + margin
    const side =
      below + height + margin <= window.innerHeight || box.top - height - margin < 0
        ? 'bottom'
        : 'top'
    const top =
      side === 'bottom'
        ? Math.min(below, window.innerHeight - height - margin)
        : box.top - height - margin
    const left = Math.min(
      Math.max(margin, box.left + box.width / 2 - width / 2),
      window.innerWidth - width - margin,
    )
    const dockTop = window.innerWidth < 700 && box.top + box.height / 2 > window.innerHeight * 0.5
    setPlacement({ top: Math.max(margin, top), left, side, dockTop })
  }, [box, pointKey, taskDone, minimized])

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

  if (minimized || paused)
    return (
      <div className="mt-pill" data-paused={paused ? '' : undefined} role="status">
        {paused ? (
          <span>
            <Sparkles size={15} aria-hidden /> Tour em pausa · feche a janela para continuar
          </span>
        ) : (
          <button type="button" onClick={() => setMinimized(false)}>
            <Sparkles size={15} aria-hidden /> Continuar o tour · {pointNumber}/{totalPoints}
          </button>
        )}
      </div>
    )

  const waiting = Boolean(point.task) && !taskDone

  return (
    <>
      {box ? (
        <div
          className="mt-hole"
          data-task={waiting ? '' : undefined}
          aria-hidden
          style={{
            transform: `translate3d(${box.left}px, ${box.top}px, 0)`,
            width: box.width,
            height: box.height,
          }}
        />
      ) : null}
      <div
        ref={pop}
        className="mt-pop"
        data-side={placement?.side}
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
        <div aria-live="polite" aria-atomic="true">
          <h2 id="mt-title" tabIndex={-1} ref={heading}>
            {point.title}
          </h2>
          <p className="mt-text">{taskDone && point.done ? point.done : point.text}</p>
          {point.task ? (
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
          <Button size="sm" variant={waiting ? 'ghost' : 'primary'} onPress={forward}>
            {waiting
              ? 'Pular'
              : lastStep && lastPoint
                ? 'Concluir'
                : lastPoint && stepIndex + 1 === firstLater
                  ? 'Ver os extras'
                  : 'Próximo'}{' '}
            <ArrowRight size={15} aria-hidden />
          </Button>
        </footer>
      </div>
    </>
  )
}
