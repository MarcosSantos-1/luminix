'use client'

import { Button } from '@heroui/react'
import {
  BellRing,
  CalendarClock,
  CalendarPlus,
  Check,
  Globe,
  Map as MapIcon,
  Scissors,
  Send,
  Smartphone,
  UserPlus,
  X,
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
  /** Nice to have: it does not hold back "Tudo pronto". */
  optional?: boolean
}

/**
 * "Primeiros passos": a floating balloon on every section with the progress and the next step.
 * A tap opens the list, which ticks itself from what the space really did. It can be hidden;
 * once everything is done it says so and steps aside.
 */
export function FirstSteps({
  api,
  scope,
  go,
  onNewAppointment,
  onInstall,
  onTour,
  getPublicUrl,
  inline = false,
}: {
  /** Settings → Ajuda: the list itself, always there. Elsewhere it is a floating balloon. */
  inline?: boolean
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
  /** Already finished when the panel was opened: the balloon does not come back. */
  const [doneBefore, setDoneBefore] = useState<boolean | null>(null)
  const [push, setPush] = useState<PushState | 'loading'>('loading')
  const [local, setLocal] = useState({ link: false, installed: false, hidden: true })
  /** The floating balloon starts closed; it opens the list on a tap. */
  const [open, setOpen] = useState(false)
  const [pushOpen, setPushOpen] = useState(false)
  const [shared, setShared] = useState('')
  /** Shown to copy by hand when the browser refuses the clipboard. */
  const [manual, setManual] = useState<string | null>(null)
  /** Loaded ahead: copying must start in the tap itself, or Safari blocks the clipboard. */
  const [publicUrl, setPublicUrl] = useState<string | null | undefined>(
    getPublicUrl ? undefined : 'https://luminix.beauty/c/seu-espaco',
  )
  const published = data?.published === true
  useEffect(() => {
    if (!getPublicUrl || !published) return
    const controller = new AbortController()
    void getPublicUrl(AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]))
      .then((url) => !controller.signal.aborted && setPublicUrl(url))
      .catch(() => !controller.signal.aborted && setPublicUrl(null))
    return () => controller.abort()
  }, [getPublicUrl, published])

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
        .then((next) => {
          setData(next)
          setDoneBefore((before) => before ?? Boolean(next.completed))
        })
        .catch(() => undefined)
  }, [api, scope])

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

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  // All the required steps done here: the space is finished for good, on every device (0100).
  useEffect(() => {
    if (!api?.ready || !data || data.completed) return
    const finished =
      data.services > 0 &&
      data.hours &&
      data.published &&
      data.clients > 0 &&
      data.appointments > 0 &&
      push === 'on' &&
      local.installed
    if (!finished) return
    void api
      .post('first-steps/done', {})
      .then(() => setData((current) => (current ? { ...current, completed: true } : current)))
      .catch(() => undefined)
  }, [api, data, push, local.installed])

  if (!data || (!inline && (local.hidden || doneBefore))) return null

  /** Old-style copy: works inside the tap where the clipboard API is not allowed. */
  function copyBySelection(text: string) {
    const field = document.createElement('textarea')
    field.value = text
    field.setAttribute('readonly', '')
    field.style.position = 'fixed'
    field.style.opacity = '0'
    document.body.append(field)
    field.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    field.remove()
    return ok
  }

  async function shareLink() {
    setManual(null)
    // Nothing to send while the site is off the air: open the place to publish it.
    if (!published && getPublicUrl) {
      go({ section: 'configuracoes', tab: 'vitrine' })
      return
    }
    const url = publicUrl
    if (!url) {
      setShared(
        url === undefined
          ? 'Carregando o endereço do site… toque de novo em instantes.'
          : 'Não encontramos o endereço do site. Confira em Configurações → Site.',
      )
      return
    }
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ text: `Agende seu horário comigo pelo link: ${url}` })
        setShared('')
        setFlag(scope, 'link')
        return
      }
    } catch (error) {
      // Closing the share sheet is not an error; anything else falls back to copying.
      if ((error as Error).name === 'AbortError') return
    }
    const copied = await navigator.clipboard
      .writeText(url)
      .then(() => true)
      .catch(() => copyBySelection(url))
    if (copied) {
      setShared('Link copiado. Cole no WhatsApp ou na bio do Instagram.')
      setFlag(scope, 'link')
    } else {
      setShared('')
      setManual(url)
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
      detail: local.link
        ? 'Link enviado'
        : 'Opcional · no WhatsApp, no status e na bio do Instagram',
      done: local.link,
      optional: true,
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
            ? 'Bloqueados: cadeado ao lado do endereço → Notificações → Permitir'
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
  // Finished once (on any device), finished for good. Only what this device still lacks to be
  // on the home screen stays open; sending the link is optional.
  const sticky = data.completed === true
  const shown = sticky
    ? items.map((item) => (item.id === 'install' || item.optional ? item : { ...item, done: true }))
    : items
  const required = shown.filter((item) => !item.optional)
  const done = required.filter((item) => item.done).length
  const complete = sticky || done === required.length
  const next = sticky
    ? shown.find((item) => item.id === 'install' && !item.done)
    : (required.find((item) => !item.done) ?? shown.find((item) => !item.done))

  const percent = complete ? 100 : Math.round((done / required.length) * 100)
  const close = () => setOpen(false)
  const runAndClose = (run: () => void) => () => {
    run()
    // Copying the link keeps the list open: the message about the copy appears inside it.
    if (window.matchMedia('(max-width: 699px)').matches) close()
  }

  return (
    <section
      className="fs"
      aria-labelledby="fs-title"
      data-open={open || inline ? '' : undefined}
      data-inline={inline ? '' : undefined}
      data-complete={complete ? '' : undefined}
    >
      {open && !inline ? (
        // Phones only (CSS): the list behaves like a modal; a tap outside closes it.
        <button type="button" className="fs-backdrop" aria-label="Fechar" onClick={close} />
      ) : null}
      {open || inline ? (
        <div className="fs-panel" id="fs-panel">
          <header className="fs-head">
            {inline ? (
              <span
                className="fs-ring"
                style={{ ['--fs-progress' as string]: `${percent * 3.6}deg` }}
                aria-hidden
              >
                <span>{complete ? <Check size={20} strokeWidth={3} /> : `${percent}%`}</span>
              </span>
            ) : null}
            <div>
              <p className="fs-kicker">Primeiros passos</p>
              <h2 id="fs-title">
                {complete
                  ? 'Tudo pronto! Seu espaço está no ar.'
                  : `${done} de ${required.length} feitos`}
              </h2>
            </div>
            {inline ? null : (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label="Fechar primeiros passos"
                onPress={close}
              >
                <X size={17} />
              </Button>
            )}
          </header>
          <div
            className="fs-bar"
            role="progressbar"
            aria-label="Primeiros passos feitos"
            aria-valuemin={0}
            aria-valuemax={required.length}
            aria-valuenow={complete ? required.length : done}
          >
            <span style={{ transform: `scaleX(${complete ? 1 : done / required.length})` }} />
          </div>
          <ol className="fs-list" id="fs-list">
            {shown.map(({ id, icon: Icon, label, detail, done: ok, action, run }, index) => (
              <li
                key={id}
                style={{ ['--i' as string]: index }}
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
                {sticky && ok && id !== 'link' ? null : (
                  <Button
                    size="sm"
                    variant={next?.id === id ? 'primary' : 'ghost'}
                    onPress={id === 'link' ? run : runAndClose(run)}
                  >
                    {action}
                  </Button>
                )}
              </li>
            ))}
          </ol>
          {shared ? (
            <p className="fs-msg" role="status">
              {shared}
            </p>
          ) : null}
          {manual ? (
            <div className="fs-manual" role="status">
              <label htmlFor="fs-manual-link">
                O navegador não deixou copiar sozinho. Copie o link abaixo:
              </label>
              <div>
                <input
                  id="fs-manual-link"
                  readOnly
                  value={manual}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button
                  size="sm"
                  onPress={() => {
                    setManual(null)
                    setShared('Pronto! Mande no WhatsApp ou coloque na bio do Instagram.')
                    setFlag(scope, 'link')
                  }}
                >
                  Já copiei
                </Button>
              </div>
            </div>
          ) : null}
          {inline ? null : (
            <footer className="fs-foot">
              <Button
                size="sm"
                variant="ghost"
                onPress={() => {
                  close()
                  onTour()
                }}
              >
                <MapIcon size={15} aria-hidden /> Refazer o tour
              </Button>
              <Button size="sm" variant="ghost" onPress={() => setFlag(scope, 'hidden')}>
                {complete ? 'Fechar a lista' : 'Ocultar por enquanto'}
              </Button>
            </footer>
          )}
        </div>
      ) : null}
      {inline ? null : (
        <button
          type="button"
          className="fs-fab"
          data-manager-spotlight="first-steps"
          aria-expanded={open}
          aria-controls="fs-panel"
          aria-label={
            complete
              ? 'Primeiros passos: tudo pronto'
              : `Primeiros passos: ${done} de ${required.length} feitos${next ? `. Próximo: ${next.label}` : ''}`
          }
          onClick={() => setOpen(!open)}
        >
          <span className="fs-ring" style={{ ['--fs-progress' as string]: `${percent * 3.6}deg` }}>
            <span>
              {complete ? <Check size={16} strokeWidth={3} /> : `${done}/${required.length}`}
            </span>
          </span>
          <span className="fs-fab-copy">
            <strong>{complete ? 'Tudo pronto!' : 'Primeiros passos'}</strong>
            {next && !complete ? (
              <small>Próximo: {next.label}</small>
            ) : (
              <small>Seu espaço está no ar</small>
            )}
          </span>
        </button>
      )}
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
