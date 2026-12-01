'use client'

import { Button } from '@heroui/react'
import { ArrowRight, ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ManagerSectionId } from './demo-data'
import type { ManagerSettingsSection } from './manager-settings-nav'
import './manager-tour.css'

export type ManagerTourStep = {
  section: ManagerSectionId
  target: string
  label: string
  settings?: ManagerSettingsSection
  /** "essencial" steps fill the agenda; "depois" ones can wait for a calmer day. */
  kind: 'essencial' | 'depois'
  title: string
  description: string
  /** One concrete thing to try on this page. */
  tip?: string
}

/**
 * Ordered by what fills the agenda first: what is sold, when, where clients book, who they are.
 * Money, stock, marketing and media come after, and the tour ends on Início with the checklist.
 */
const steps: readonly ManagerTourStep[] = [
  {
    section: 'servicos',
    target: 'section-heading',
    label: 'Serviços',
    kind: 'essencial',
    title: 'Comece pelos seus serviços',
    description:
      'Tudo o que as clientes veem no site e na agenda sai daqui: nome, preço, duração e quem atende. Os serviços do cadastro já estão aqui.',
    tip: 'Confira preços e durações. Toque em um serviço para ajustar.',
  },
  {
    section: 'agenda',
    target: 'schedule',
    label: 'Horários',
    kind: 'essencial',
    title: 'Sua agenda e seus horários',
    description:
      'A agenda mostra a semana inteira. Em Horários você muda o expediente, as pausas e os dias especiais, como feriados.',
    tip: 'Se aparecer um aviso de feriados, confirme se abre ou fecha em cada um.',
  },
  {
    section: 'configuracoes',
    target: 'settings-vitrine',
    label: 'Vitrine e site',
    settings: 'vitrine',
    kind: 'essencial',
    title: 'Seu site e o link para as clientes',
    description:
      'Coloque o site no ar, escolha o endereço e personalize cores e fotos. Pelo link as clientes agendam sozinhas, a qualquer hora.',
    tip: 'Mande o link no WhatsApp e coloque na bio do Instagram.',
  },
  {
    section: 'clientes',
    target: 'add-client',
    label: 'Adicionar cliente',
    kind: 'essencial',
    title: 'Suas clientes em um só lugar',
    description:
      'Quem agenda pelo site entra aqui sozinha. As clientes que você já atende você cadastra em Adicionar cliente, com telefone e histórico.',
  },
  {
    section: 'financeiro',
    target: 'section-heading',
    label: 'Financeiro',
    kind: 'depois',
    title: 'Financeiro',
    description:
      'Cada atendimento concluído vira entrada aqui. Você também lança despesas e vê o que sobra no mês.',
  },
  {
    section: 'estoque',
    target: 'section-heading',
    label: 'Estoque',
    kind: 'depois',
    title: 'Estoque',
    description:
      'Produtos e materiais, com aviso quando algo estiver acabando. Dá para deixar para depois.',
  },
  {
    section: 'marketing',
    target: 'section-heading',
    label: 'Marketing',
    kind: 'depois',
    title: 'Marketing',
    description:
      'Promoções, pacotes e recados para trazer as clientes de volta. Vale explorar quando a agenda estiver andando.',
  },
  {
    section: 'midia',
    target: 'section-heading',
    label: 'Mídia',
    kind: 'depois',
    title: 'Mídia',
    description:
      'Suas fotos em um só lugar: as do site, as dos serviços e o antes e depois de cada cliente.',
  },
  {
    section: 'inicio',
    target: 'first-steps',
    label: 'Primeiros passos',
    kind: 'essencial',
    title: 'Início e primeiros passos',
    description:
      'O Início mostra o dia e a semana. A lista de primeiros passos se marca sozinha conforme você avança.',
    tip: 'No fim, ative os avisos para saber na hora de cada novo agendamento.',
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
  onStep: (step: ManagerTourStep | null) => void
  /** Leaves the tour midway (X or Esc). */
  onClose: () => void
  /** Last step done: the welcome screen comes next. */
  onFinish: () => void
}) {
  const available = managerTourSteps(canManageSettings, sections)
  const [position, setIndex] = useState(0)
  const [collapsed, setCollapsed] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const index = Math.min(position, available.length - 1)
  const step = available[index]
  const last = index === available.length - 1
  const firstLater = available.findIndex(({ kind }) => kind === 'depois')

  useEffect(() => {
    const frame = requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [])

  function goTo(next: number) {
    setIndex(next)
    setCollapsed(false)
    onStep(available[next])
  }

  return (
    <aside
      className="manager-tour"
      data-manager-spotlight="guide"
      aria-labelledby="manager-tour-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="manager-tour-header">
        <h2 id="manager-tour-title" tabIndex={-1} ref={heading}>
          Tour do painel{' '}
          <span>
            · {index + 1} de {available.length}
          </span>
        </h2>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={collapsed ? 'Expandir tour' : 'Recolher tour e usar a página'}
          aria-expanded={!collapsed}
          aria-controls="manager-tour-content"
          onPress={() => {
            setCollapsed(!collapsed)
            onStep(collapsed ? step : null)
          }}
        >
          {collapsed ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </Button>
        <Button isIconOnly size="sm" variant="ghost" aria-label="Sair do tour" onPress={onClose}>
          <X size={17} />
        </Button>
      </div>
      <ol className="manager-tour-dots" aria-label="Etapas do tour">
        {available.map((item, at) => (
          <li key={`${item.section}-${item.target}`}>
            <button
              type="button"
              aria-label={`${at + 1}. ${item.label}`}
              aria-current={at === index ? 'step' : undefined}
              data-kind={item.kind}
              data-done={at < index ? '' : undefined}
              onClick={() => goTo(at)}
            />
          </li>
        ))}
      </ol>
      <div id="manager-tour-content" className="manager-tour-content" hidden={collapsed}>
        <div aria-live="polite" aria-atomic="true">
          <p className="manager-tour-kind" data-kind={step.kind}>
            {step.kind === 'essencial' ? 'Essencial' : 'Para explorar depois'}
          </p>
          <h3>{step.title}</h3>
          <p>{step.description}</p>
          {step.tip ? <p className="manager-tour-tip">{step.tip}</p> : null}
          <p className="manager-tour-target">
            <ArrowRight size={15} aria-hidden="true" /> <strong>{step.label}</strong>
          </p>
        </div>
        <div className="manager-tour-actions">
          {index > 0 && (
            <Button size="sm" variant="ghost" onPress={() => goTo(index - 1)}>
              Voltar
            </Button>
          )}
          {step.kind === 'depois' && !last ? (
            <Button size="sm" variant="ghost" onPress={() => goTo(available.length - 1)}>
              Pular extras
            </Button>
          ) : null}
          <Button size="sm" onPress={last ? onFinish : () => goTo(index + 1)}>
            {last ? 'Concluir' : index + 1 === firstLater ? 'Ver os extras' : 'Próximo'}{' '}
            <ArrowRight size={15} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </aside>
  )
}
