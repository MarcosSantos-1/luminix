'use client'

import { ArrowDown, ArrowUp, Check, Search, Smartphone, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { clientHomeServicesMax, clientThemes } from '@luminix/contracts/client-theme'
import { useClinicApi, useClinicResource } from './clinic-api'
import {
  LoadError,
  SaveBar,
  SettingsCard,
  SettingsSkeleton,
  StatusPill,
  type SaveState,
} from './settings-kit'

type ClientApp = { theme: string; services: string[] }
type Data = {
  clientApp: ClientApp
  siteTheme: string
  services: { id: string; name: string; category: string }[]
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Look of the client area (portal /cliente): its own color, including palettes the public site
 * does not have yet, and the services shown first on its home. Saved apart from the site editor.
 */
export function ClientAppSettings({ clinicId }: { clinicId: string }) {
  const api = useClinicApi(clinicId)
  const resource = useClinicResource<Data>(api, 'client-app')
  const [draft, setDraft] = useState<ClientApp | null>(null)
  const [state, setState] = useState<SaveState>({ status: 'idle' })
  const [query, setQuery] = useState('')

  const data = resource.data
  const saved = data?.clientApp
  const form = draft ?? saved
  const byId = useMemo(
    () => new Map((data?.services ?? []).map((service) => [service.id, service])),
    [data?.services],
  )

  if (resource.error && !data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (!data || !saved || !form) return <SettingsSkeleton cards={1} />

  // Pinned services that were archived since are dropped silently.
  const pinned = form.services.filter((id) => byId.has(id))
  const dirty = form.theme !== saved.theme || pinned.join() !== saved.services.join()
  const shown = clientThemes.find((theme) => theme.id === (form.theme || data.siteTheme))
  const full = pinned.length >= clientHomeServicesMax
  const term = fold(query.trim())
  const matches = data.services.filter(
    (service) =>
      !pinned.includes(service.id) &&
      (!term || fold(`${service.name} ${service.category}`).includes(term)),
  )

  const patch = (next: Partial<ClientApp>) => {
    setDraft({ ...form, services: pinned, ...next })
    setState({ status: 'idle' })
  }
  const move = (index: number, step: number) => {
    const list = [...pinned]
    const [item] = list.splice(index, 1)
    list.splice(index + step, 0, item!)
    patch({ services: list })
  }

  async function save() {
    const next = { theme: form!.theme, services: pinned }
    setState({ status: 'saving' })
    try {
      await api.put('client-app', next)
      resource.setData({ ...data!, clientApp: next })
      setDraft(null)
      setState({ status: 'saved', message: 'Pronto! A área do cliente já está com o novo visual.' })
    } catch {
      setState({ status: 'error', message: 'Não foi possível salvar. Tente de novo.' })
    }
  }

  return (
    <SettingsCard
      icon={<Smartphone size={20} />}
      title="Área do cliente"
      description="O que suas clientes veem ao entrar para agendar: a cor principal e os serviços que aparecem primeiro."
      badge={<StatusPill tone="info">{shown?.label ?? 'Padrão'}</StatusPill>}
      help={{
        title: 'Onde isso aparece?',
        text: 'Na área do cliente (login, agenda, histórico e tela inicial). O site público continua com a cor escolhida em “Editar site público”.',
      }}
    >
      <div className="cae-editor">
        <div className="cae-editor-main">
          <section className="cae-editor-block" aria-labelledby="cae-color-title">
            <h4 id="cae-color-title">Cor principal</h4>
            <div className="cae-swatches" role="radiogroup" aria-label="Cor principal">
              <button
                type="button"
                role="radio"
                aria-checked={form.theme === ''}
                className="cae-swatch is-site"
                onClick={() => patch({ theme: '' })}
              >
                <span aria-hidden className="cae-swatch-dot">
                  {form.theme === '' ? <Check size={14} /> : null}
                </span>
                Igual ao site
              </button>
              {clientThemes.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={form.theme === theme.id}
                  className="cae-swatch"
                  onClick={() => patch({ theme: theme.id })}
                >
                  <span
                    aria-hidden
                    className="cae-swatch-dot"
                    style={{
                      background: `linear-gradient(135deg, ${theme.deep}, ${theme.accent})`,
                    }}
                  >
                    {form.theme === theme.id ? <Check size={14} /> : null}
                  </span>
                  {theme.label}
                </button>
              ))}
            </div>
          </section>

          <section className="cae-editor-block" aria-labelledby="cae-services-title">
            <h4 id="cae-services-title">
              Serviços em destaque na tela inicial{' '}
              <small>
                {pinned.length}/{clientHomeServicesMax}
              </small>
            </h4>
            <p className="settings-muted">
              Os escolhidos aparecem primeiro, nesta ordem. As vagas que sobrarem mostram serviços
              sorteados de categorias diferentes a cada visita.
            </p>
            {pinned.length ? (
              <ol className="cae-pinned">
                {pinned.map((id, index) => {
                  const service = byId.get(id)!
                  return (
                    <li key={id}>
                      <span className="cae-pinned-order">{index + 1}</span>
                      <span className="cae-pinned-name">
                        <strong>{service.name}</strong>
                        <small>{service.category}</small>
                      </span>
                      <button
                        type="button"
                        aria-label={`Subir ${service.name}`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Descer ${service.name}`}
                        disabled={index === pinned.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Tirar ${service.name} do destaque`}
                        onClick={() => patch({ services: pinned.filter((item) => item !== id) })}
                      >
                        <X size={14} />
                      </button>
                    </li>
                  )
                })}
              </ol>
            ) : null}
            {full ? (
              <p className="settings-muted">
                Limite de {clientHomeServicesMax} destaques atingido.
              </p>
            ) : data.services.length ? (
              <div className="cae-picker">
                <label className="cae-search">
                  <Search size={15} aria-hidden />
                  <input
                    type="search"
                    value={query}
                    placeholder="Buscar serviço para destacar"
                    aria-label="Buscar serviço para destacar"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <ul className="cae-options">
                  {matches.slice(0, 40).map((service) => (
                    <li key={service.id}>
                      <button
                        type="button"
                        onClick={() => patch({ services: [...pinned, service.id] })}
                      >
                        <strong>{service.name}</strong>
                        <small>{service.category}</small>
                      </button>
                    </li>
                  ))}
                  {!matches.length ? (
                    <li className="settings-muted">Nenhum serviço encontrado.</li>
                  ) : null}
                </ul>
              </div>
            ) : (
              <p className="settings-muted">Cadastre serviços para escolher os destaques.</p>
            )}
          </section>
        </div>

        {/* Small phone with the chosen palette, so the color is judged in context. */}
        <div
          className="cae-phone"
          aria-hidden
          style={
            shown
              ? ({
                  '--cae-deep': shown.deep,
                  '--cae-accent': shown.accent,
                  '--cae-light': shown.light,
                } as React.CSSProperties)
              : undefined
          }
        >
          <div className="cae-phone-hero">
            <small>Olá, Ana</small>
            <strong>Seu próximo horário</strong>
            <span>Amanhã · 14h30</span>
          </div>
          <div className="cae-phone-row">
            {[0, 1, 2].map((slot) => {
              const service = byId.get(pinned[slot] ?? '')
              return (
                <span key={slot} className={slot === 0 ? 'is-dark' : ''}>
                  <i />
                  <b>{service?.name ?? 'Serviço'}</b>
                </span>
              )
            })}
          </div>
          <span className="cae-phone-cta">Agendar</span>
        </div>
      </div>
      <SaveBar
        dirty={dirty}
        state={state}
        onSave={() => void save()}
        onDiscard={() => {
          setDraft(null)
          setState({ status: 'idle' })
        }}
      />
    </SettingsCard>
  )
}
