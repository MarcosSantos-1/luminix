'use client'

import { Button } from '@heroui/react'
import {
  BellRing,
  CalendarClock,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Globe,
  Map as MapIcon,
  Scissors,
  Send,
  Smartphone,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  appInstalled,
  firstStepsEvent,
  readFlag,
  setFlag,
  type FirstStepsData,
} from '@/lib/first-steps'
import { pushState, type PushState } from '@/lib/web-push'
import { QuickModal } from './quick-modal'
import type { ClinicApi } from './settings/clinic-api'
import type { GoTarget } from './workspace/workspace-signals'
import { PushSettings } from './workspace/push-settings'
import './first-steps.css'

/** The demo panel has no clinic behind it: a space fresh out of the onboarding. */
const demoData: FirstStepsData = {
  services: 6,
  hours: true,
  published: false,
  clients: 0,
  appointments: 0,
}

type Item = {
  id: string
  icon: LucideIcon
  label: string
  detail: string
  done: boolean
  action: string
  run: () => void
}

/**
 * "Primeiros passos": a short list on Início that ticks itself from what the space really did.
 * It can be hidden; once everything is done it says so and steps aside.
 */
export function FirstSteps({
  api,
  scope,
  go,
  onNewAppointment,
  onInstall,
  onTour,
  getPublicUrl,
}: {
  api?: ClinicApi
  /** Clinic id (or "preview"): local marks belong to one space. */
  scope: string
  go: (target: GoTarget) => void
  onNewAppointment: () => void
  onInstall: () => void
  onTour: () => void
  getPublicUrl?: (signal: AbortSignal) => Promise<string | null>
}) {
  const [data, setData] = useState<FirstStepsData | null>(api ? null : demoData)
  const [push, setPush] = useState<PushState | 'loading'>('loading')
  const [local, setLocal] = useState({ link: false, installed: false, hidden: true })
  const [open, setOpen] = useState(true)
  const [pushOpen, setPushOpen] = useState(false)
  const [shared, setShared] = useState('')

  const refresh = useCallback(() => {
    setLocal({
      link: readFlag(scope, 'link'),
      installed: appInstalled(),
      hidden: readFlag(scope, 'hidden'),
    })
    void pushState()
      .then(setPush)
      .catch(() => setPush('unsupported'))
    if (api?.ready)
      void api
        .get<FirstStepsData>('first-steps')
        .then(setData)
        .catch(() => undefined)
  }, [api, scope])

  // A phone starts with the short version (progress and the next step); a computer opens it.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the screen is known only here
    if (window.matchMedia('(max-width: 560px)').matches) setOpen(false)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads storage and the API once
    refresh()
    const again = () => refresh()
    const visible = () => document.visibilityState === 'visible' && refresh()
    window.addEventListener(firstStepsEvent, again)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener(firstStepsEvent, again)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [refresh])

  if (!data || local.hidden) return null

  async function shareLink() {
    const url = getPublicUrl
      ? await getPublicUrl(AbortSignal.timeout(10_000)).catch(() => null)
      : 'https://luminix.beauty/c/seu-espaco'
    if (!url) {
      go({ section: 'configuracoes', tab: 'vitrine' })
      return
    }
    const text = `Agende seu horário comigo pelo link: ${url}`
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ text })
        setShared('')
      } else {
        await navigator.clipboard.writeText(url)
        setShared('Link copiado. Cole no WhatsApp ou na bio do Instagram.')
      }
      setFlag(scope, 'link')
    } catch (error) {
      // Closing the share sheet is not an error worth showing.
      if ((error as Error).name !== 'AbortError')
        setShared('Não deu para copiar. Abra a vitrine e copie o endereço pelo navegador.')
    }
  }

  const pushBlocked = push === 'denied'
  const pushUnsupported = push === 'unsupported'
  const items: Item[] = [
    {
      id: 'services',
      icon: Scissors,
      label: 'Conferir seus serviços',
      detail: data.services
        ? `${data.services} ${data.services === 1 ? 'serviço ativo' : 'serviços ativos'}`
        : 'Cadastre o que você atende, com preço e duração',
      done: data.services > 0,
      action: data.services ? 'Revisar' : 'Cadastrar',
      run: () => go({ section: 'servicos' }),
    },
    {
      id: 'hours',
      icon: CalendarClock,
      label: 'Definir os horários da agenda',
      detail: data.hours ? 'Expediente definido' : 'Os dias e horas em que você atende',
      done: data.hours,
      action: 'Abrir agenda',
      run: () => go({ section: 'agenda' }),
    },
    {
      id: 'published',
      icon: Globe,
      label: 'Colocar o site no ar',
      detail: data.published ? 'Seu site está no ar' : 'Para as clientes agendarem sozinhas',
      done: data.published,
      action: data.published ? 'Personalizar' : 'Publicar',
      run: () => go({ section: 'configuracoes', tab: 'vitrine' }),
    },
    {
      id: 'link',
      icon: Send,
      label: 'Mandar o link para as clientes',
      detail: local.link ? 'Link enviado' : 'No WhatsApp, no status e na bio do Instagram',
      done: local.link,
      action: local.link ? 'Mandar de novo' : 'Copiar link',
      run: () => void shareLink(),
    },
    {
      id: 'clients',
      icon: UserPlus,
      label: 'Cadastrar uma cliente',
      detail: data.clients ? `${data.clients} no cadastro` : 'Quem você já atende',
      done: data.clients > 0,
      action: 'Adicionar',
      run: () => go({ section: 'clientes', create: true }),
    },
    {
      id: 'appointments',
      icon: CalendarPlus,
      label: 'Marcar o primeiro agendamento',
      detail: data.appointments ? 'A agenda já começou' : 'Por você ou pelo site',
      done: data.appointments > 0,
      action: 'Agendar',
      run: onNewAppointment,
    },
    {
      id: 'push',
      icon: BellRing,
      label: 'Ativar os avisos de agendamento',
      detail:
        push === 'on'
          ? 'Ligados neste aparelho'
          : pushBlocked
            ? 'Bloqueados pelo navegador: libere no cadeado ao lado do endereço'
            : pushUnsupported
              ? 'Neste navegador, os avisos chegam com o Luminix na tela inicial'
              : 'Saiba na hora de cada agendamento e cancelamento',
      done: push === 'on',
      action: pushUnsupported ? 'Ver como' : 'Ativar',
      run: () => (pushUnsupported ? onInstall() : setPushOpen(true)),
    },
    {
      id: 'install',
      icon: Smartphone,
      label: 'Ter o Luminix na tela inicial',
      detail: local.installed ? 'Pronto' : 'Abre em um toque, como um app',
      done: local.installed,
      action: 'Como fazer',
      run: onInstall,
    },
  ]
  const done = items.filter((item) => item.done).length
  const complete = done === items.length
  const next = items.find((item) => !item.done)

  return (
    <section
      className="fs"
      data-manager-spotlight="first-steps"
      aria-labelledby="fs-title"
      data-complete={complete ? '' : undefined}
    >
      <header className="fs-head">
        <div>
          <p className="fs-kicker">Primeiros passos</p>
          <h2 id="fs-title">
            {complete ? 'Tudo pronto! Seu espaço está no ar.' : `${done} de ${items.length} feitos`}
          </h2>
        </div>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={open ? 'Recolher primeiros passos' : 'Mostrar primeiros passos'}
          aria-expanded={open}
          aria-controls="fs-list"
          onPress={() => setOpen(!open)}
        >
          {open ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
        </Button>
      </header>
      <div
        className="fs-bar"
        role="progressbar"
        aria-label="Primeiros passos feitos"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
      >
        <span style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      {!open && next ? (
        <div className="fs-next">
          <p>
            Próximo: <strong>{next.label}</strong>
          </p>
          <Button size="sm" onPress={next.run}>
            {next.action}
          </Button>
        </div>
      ) : null}
      {open ? (
        <>
          <ol className="fs-list" id="fs-list">
            {items.map(({ id, icon: Icon, label, detail, done: ok, action, run }) => (
              <li
                key={id}
                data-done={ok ? '' : undefined}
                data-next={next?.id === id ? '' : undefined}
              >
                <span className="fs-check" aria-hidden>
                  {ok ? <Check size={14} strokeWidth={3} /> : <Icon size={15} />}
                </span>
                <span className="fs-text">
                  <strong>
                    {label}
                    {ok ? <span className="fs-sr"> (feito)</span> : null}
                  </strong>
                  <small>{detail}</small>
                </span>
                <Button size="sm" variant={next?.id === id ? 'primary' : 'ghost'} onPress={run}>
                  {action}
                </Button>
              </li>
            ))}
          </ol>
          {shared ? (
            <p className="fs-msg" role="status">
              {shared}
            </p>
          ) : null}
          <footer className="fs-foot">
            <Button size="sm" variant="ghost" onPress={onTour}>
              <MapIcon size={15} aria-hidden /> Refazer o tour
            </Button>
            <Button size="sm" variant="ghost" onPress={() => setFlag(scope, 'hidden')}>
              {complete ? 'Fechar a lista' : 'Ocultar por enquanto'}
            </Button>
          </footer>
        </>
      ) : null}
      <QuickModal
        isOpen={pushOpen}
        onOpenChange={setPushOpen}
        title="Avisos de agendamento"
        subtitle="Receba uma notificação quando uma cliente agendar, cancelar ou confirmar presença, mesmo com o Luminix fechado."
        footer={<Button onPress={() => setPushOpen(false)}>Fechar</Button>}
      >
        {api ? (
          <PushSettings api={api} className="fs-push" />
        ) : (
          <p className="settings-muted">No painel do seu espaço, o botão Ativar liga os avisos.</p>
        )}
      </QuickModal>
    </section>
  )
}
