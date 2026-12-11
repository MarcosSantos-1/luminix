'use client'

import { Button, Spinner } from '@heroui/react'
import {
  ArrowLeft,
  Check,
  Copy,
  GripVertical,
  Image as ImageIcon,
  ImagePlus,
  Monitor,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Save,
  Shuffle,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clientHomeServicesMax, clientThemes } from '@luminix/contracts/client-theme'
import { homeServices } from '@luminix/contracts/home-services'
import { useClinicApi } from '@/components/manager/settings/clinic-api'
import { HelpTip, Hint } from '@/components/manager/settings/settings-kit'
import { publicSiteOrigin } from '@/lib/public-site'
import { normalize, type ShowcaseResponse } from './site-editor'
import './site-editor.css'

type ClientApp = { theme: string; services: string[] }
/** Service photos are the site's (showcase.servicePhotos): one photo per service everywhere. */
type ServicePhoto = { serviceId: string; assetId: string }
type Data = {
  clientApp: ClientApp
  siteTheme: string
  services: { id: string; name: string; category: string }[]
}
type HomeService = {
  id: string
  name: string
  category: string
  isEvaluation?: boolean
  bookingMode?: string
  rentalDates?: string[] | null
}
type Projection = { clinic: Record<string, unknown> }
const panelTabs = [
  { id: 'cores', label: 'Cores', icon: Palette },
  { id: 'servicos', label: 'Destaques', icon: Sparkles },
  { id: 'fotos', label: 'Fotos', icon: ImageIcon },
] as const

/**
 * Editor of the client area (portal /cliente): its own color and the services shown first on
 * the home, with a live preview of the home as a client sees it. Same shell as the site editor.
 */
export function ClientAreaEditor({
  clinic,
  backHref,
}: {
  clinic: { id: string; name: string }
  backHref: string
}) {
  const api = useClinicApi(clinic.id)
  const frame = useRef<HTMLIFrameElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const photoTarget = useRef<string | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [projection, setProjection] = useState<Projection | null>(null)
  const [showcase, setShowcase] = useState<ShowcaseResponse | null>(null)
  const [value, setValue] = useState<ClientApp | null>(null)
  const [saved, setSaved] = useState<ClientApp | null>(null)
  const [servicePhotos, setServicePhotos] = useState<ServicePhoto[]>([])
  const [savedPhotos, setSavedPhotos] = useState<ServicePhoto[]>([])
  const [photos, setPhotos] = useState<Map<string, string>>(new Map())
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  const [frameReady, setFrameReady] = useState(false)
  const [device, setDevice] = useState<'desktop' | 'mobile'>('mobile')
  const [seed, setSeed] = useState(1)
  /** Phones: the panel covers half of the preview, so it can be put away. */
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<'cores' | 'servicos' | 'fotos'>('cores')
  /** Service being swapped ('' = none), and the text typed to find another one. */
  const [swapping, setSwapping] = useState('')
  const [search, setSearch] = useState('')
  const [dragging, setDragging] = useState('')
  const [busy, setBusy] = useState<'' | 'saving' | 'uploading'>('')
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (!api.ready) return
    let active = true
    void Promise.all([
      api.get<Data>('client-app'),
      api.get<Projection>('showcase/preview'),
      api.get<ShowcaseResponse>('showcase'),
    ])
      .then(([body, preview, site]) => {
        if (!active) return
        const ids = new Set(body.services.map((service) => service.id))
        // Services archived since they were pinned are dropped.
        const current = {
          theme: body.clientApp.theme,
          services: body.clientApp.services.filter((id) => ids.has(id)),
        }
        const currentPhotos = normalize(site).servicePhotos
        setData(body)
        setProjection(preview)
        setShowcase(site)
        setValue(current)
        setSaved(current)
        setServicePhotos(currentPhotos)
        setSavedPhotos(currentPhotos)
        setPhotos(new Map(site.photos.map(({ id, url }) => [id, url])))
        setLoadError('')
      })
      .catch(() => active && setLoadError('Não conseguimos abrir o editor agora.'))
    return () => {
      active = false
    }
  }, [api, retry])

  const lookDirty = JSON.stringify(value) !== JSON.stringify(saved)
  const photosDirty = JSON.stringify(servicePhotos) !== JSON.stringify(savedPhotos)
  const dirty = lookDirty || photosDirty
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Unsaved photos show in the preview right away.
  const previewClinic = useMemo(() => {
    if (!projection || !value) return null
    const shown = servicePhotos.flatMap(({ serviceId, assetId }) => {
      const photoUrl = photos.get(assetId)
      return photoUrl ? [{ serviceId, photoUrl }] : []
    })
    const photoFor = new Map(shown.map((item) => [item.serviceId, item.photoUrl]))
    const featured = (projection.clinic.featured ?? []) as { serviceId: string }[]
    return {
      ...projection.clinic,
      clientApp: value,
      servicePhotos: shown,
      featured: featured.map(({ serviceId }) => ({
        serviceId,
        photoUrl: photoFor.get(serviceId) ?? null,
      })),
    }
  }, [projection, value, servicePhotos, photos])
  // The same draw as the client's home (@luminix/contracts/home-services), so the list is
  // exactly what the preview shows.
  const bookable = useMemo(() => {
    const today = new Date().toLocaleDateString('en-CA')
    return ((previewClinic as { services?: HomeService[] } | null)?.services ?? []).filter(
      (service) =>
        (service.bookingMode !== 'manual_release' && !Array.isArray(service.rentalDates)) ||
        (service.rentalDates ?? []).some((date) => date >= today),
    )
  }, [previewClinic])
  const shown = useMemo(
    () => homeServices(bookable, value?.services ?? [], clientHomeServicesMax, seed),
    [bookable, value?.services, seed],
  )
  const shownIds = shown.map((service) => service.id)
  const pin = (services: string[]) => {
    setValue((current) => current && { ...current, services })
    setNotice(null)
  }
  // Order only holds for pinned cards: moving one pins everything down to where it landed.
  const moveTo = (id: string, over: string) => {
    const from = shownIds.indexOf(id)
    const to = shownIds.indexOf(over)
    if (from < 0 || to < 0 || from === to) return
    const next = [...shownIds]
    next.splice(to, 0, ...next.splice(from, 1))
    pin(next.slice(0, Math.max(from, to, (value?.services.length ?? 0) - 1) + 1))
  }
  const replace = (id: string, other: string) => {
    const next = [...shownIds]
    const at = next.indexOf(id)
    if (at < 0) return
    const taken = next.indexOf(other)
    if (taken >= 0) next[taken] = id
    next[at] = other
    pin(next.slice(0, Math.max(at, taken, (value?.services.length ?? 0) - 1) + 1))
    setSwapping('')
    setSearch('')
  }
  // Taking a card off keeps the others where they are and gives its place to one not shown.
  const removeCard = (id: string) => {
    const spare = bookable.find((service) => !shownIds.includes(service.id))
    if (spare) replace(id, spare.id)
    else
      setNotice({
        kind: 'error',
        text: 'Todos os seus serviços já cabem na tela, então não há outro para entrar no lugar.',
      })
  }
  const swap = (id: string) => {
    setOpen(true)
    setTab('servicos')
    setSwapping(id)
    setSearch('')
  }
  const home = useRef({ move: moveTo, remove: removeCard, swap })
  useEffect(() => {
    home.current = { move: moveTo, remove: removeCard, swap }
  })

  // Dragging inside the panel; pointer events so it also works with a finger.
  useEffect(() => {
    if (!dragging) return
    const onMove = (event: PointerEvent) => {
      const row = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-home-row]')
      const over = row?.dataset.homeRow
      if (over && over !== dragging) home.current.move(dragging, over)
    }
    const stop = () => setDragging('')
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [dragging])

  const origin = publicSiteOrigin()
  const send = useCallback(
    (message: unknown) => frame.current?.contentWindow?.postMessage(message, origin),
    [origin],
  )
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return
      const message = event.data as {
        type?: string
        action?: string
        id?: string
        over?: string
      }
      if (message?.type === 'luminix:client-preview-ready') setFrameReady(true)
      if (message?.type === 'luminix:client-home' && message.id) {
        if (message.action === 'move' && message.over) home.current.move(message.id, message.over)
        else if (message.action === 'remove') home.current.remove(message.id)
        else if (message.action === 'replace') home.current.swap(message.id)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [origin])
  useEffect(() => {
    if (frameReady && previewClinic)
      send({ type: 'luminix:client-preview', clinic: previewClinic, seed })
  }, [frameReady, previewClinic, seed, send])

  if (loadError)
    return (
      <div className="se-status" role="alert">
        <p>{loadError}</p>
        <Button onPress={() => setRetry((count) => count + 1)}>
          <RotateCcw size={16} aria-hidden /> Tentar novamente
        </Button>
        <Link href={backHref}>Voltar ao painel</Link>
      </div>
    )

  const loading = !data || !value
  const patch = (next: Partial<ClientApp>) => {
    setValue((current) => current && { ...current, ...next })
    setNotice(null)
  }

  const photoOf = (serviceId: string) =>
    servicePhotos.find((item) => item.serviceId === serviceId)?.assetId
  const setPhoto = (serviceId: string, assetId: string | null) => {
    setServicePhotos((current) => [
      ...current.filter((item) => item.serviceId !== serviceId),
      ...(assetId ? [{ serviceId, assetId }] : []),
    ])
    setNotice(null)
  }

  async function uploadPhoto(file: File, serviceId: string) {
    setBusy('uploading')
    setNotice(null)
    try {
      const asset = await api.upload('public_photo', file)
      setPhotos((current) => new Map(current).set(asset.id, asset.url))
      setServicePhotos((current) => [
        ...current.filter((item) => item.serviceId !== serviceId),
        { serviceId, assetId: asset.id },
      ])
      setNotice({ kind: 'ok', text: 'Foto enviada! Clique em Salvar para publicar.' })
    } catch (cause) {
      setNotice({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Não foi possível enviar a foto.',
      })
    } finally {
      setBusy('')
    }
  }

  async function save() {
    if (!value || !showcase) return
    setBusy('saving')
    setNotice(null)
    try {
      if (lookDirty) await api.put('client-app', value)
      if (photosDirty) {
        // Photos live in the site showcase: send it as saved, with only the photos changed.
        const site = normalize(showcase)
        await api.put('showcase', {
          ...site,
          title: site.title.trim(),
          subtitle: site.subtitle.trim(),
          servicePhotos,
        })
        setShowcase({ ...showcase, showcase: { ...showcase.showcase, servicePhotos } })
      }
      setSaved(value)
      setSavedPhotos(servicePhotos)
      setNotice({ kind: 'ok', text: 'Pronto! A área do cliente foi atualizada.' })
    } catch {
      setNotice({
        kind: 'error',
        text: 'Não foi possível salvar. Confira a internet e tente de novo.',
      })
    } finally {
      setBusy('')
    }
  }

  const siteTheme = clientThemes.find((theme) => theme.id === data?.siteTheme)

  return (
    <div className="se-shell" data-device={device} data-panel={open ? 'open' : 'closed'}>
      <header className="se-topbar">
        <Link className="se-back" href={backHref}>
          <ArrowLeft size={18} aria-hidden /> <span>Voltar ao painel</span>
        </Link>
        <div className="se-title">
          <strong>Editar área do cliente</strong>
        </div>
        <div className="se-actions">
          <div className="se-device" role="group" aria-label="Ver como">
            <Hint label="Ver como no computador">
              <Button
                isIconOnly
                variant={device === 'desktop' ? 'secondary' : 'ghost'}
                aria-pressed={device === 'desktop'}
                aria-label="Ver como no computador"
                onPress={() => setDevice('desktop')}
              >
                <Monitor size={17} />
              </Button>
            </Hint>
            <Hint label="Ver como no celular">
              <Button
                isIconOnly
                variant={device === 'mobile' ? 'secondary' : 'ghost'}
                aria-pressed={device === 'mobile'}
                aria-label="Ver como no celular"
                onPress={() => setDevice('mobile')}
              >
                <Smartphone size={17} />
              </Button>
            </Hint>
          </div>
          <Button
            className="se-save"
            onPress={() => void save()}
            isDisabled={!dirty || busy !== ''}
          >
            {busy === 'saving' ? <Spinner size="sm" aria-hidden /> : <Save size={16} aria-hidden />}
            {busy === 'saving' ? 'Salvando…' : dirty ? 'Salvar' : 'Salvo'}
          </Button>
        </div>
      </header>

      <div className="se-stage">
        <div className="se-frame-wrap">
          <iframe
            ref={frame}
            className="se-frame"
            src={`${origin}/cliente/previa`}
            title="Prévia da área do cliente"
          />
          {!frameReady || loading ? (
            <div className="se-frame-loading" role="status">
              <Spinner aria-hidden /> Carregando a prévia da área do cliente…
            </div>
          ) : null}
          <p className="se-frame-hint">
            <Sparkles size={14} aria-hidden /> Tela inicial como suas clientes veem{' '}
            {device === 'mobile' ? 'no celular' : 'no computador'}
          </p>
        </div>

        <aside className="se-panel" aria-label="Painel de edição">
          <div className="se-panel-head">
            <strong>O que você quer mudar?</strong>
            <Hint label="Esconder o painel">
              <Button
                isIconOnly
                variant="ghost"
                aria-label="Esconder o painel"
                onPress={() => setOpen(false)}
              >
                <PanelRightClose size={18} />
              </Button>
            </Hint>
          </div>
          <nav className="se-tabs is-three" aria-label="Partes da área do cliente">
            {panelTabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className="se-tab"
                aria-current={tab === id ? 'true' : undefined}
                onClick={() => setTab(id)}
              >
                <Icon size={18} aria-hidden />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="se-panel-body">
            {loading ? (
              <div className="se-panel-loading" role="status">
                <Spinner aria-hidden /> Carregando suas informações…
              </div>
            ) : tab === 'cores' ? (
              <section className="se-section" aria-labelledby="ca-colors">
                <h2 id="ca-colors">
                  <Palette size={17} aria-hidden /> Cor principal
                  <HelpTip title="Muda o site também?">
                    Não. Esta cor vale só para a área do cliente (login, agenda, histórico e tela
                    inicial). “Igual ao site” acompanha a cor do site público.
                  </HelpTip>
                </h2>
                <div className="se-themes">
                  <button
                    type="button"
                    className="se-theme"
                    aria-pressed={value.theme === ''}
                    onClick={() => patch({ theme: '' })}
                  >
                    <span
                      className="se-swatch"
                      style={
                        siteTheme
                          ? {
                              background: `linear-gradient(135deg, ${siteTheme.deep}, ${siteTheme.accent})`,
                            }
                          : undefined
                      }
                      aria-hidden
                    />
                    Igual ao site
                    {value.theme === '' ? <Check size={15} aria-hidden /> : null}
                  </button>
                  {clientThemes.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      className="se-theme"
                      aria-pressed={value.theme === theme.id}
                      onClick={() => patch({ theme: theme.id })}
                    >
                      <span
                        className="se-swatch"
                        style={{
                          background: `linear-gradient(135deg, ${theme.deep}, ${theme.accent})`,
                        }}
                        aria-hidden
                      />
                      {theme.label}
                      {value.theme === theme.id ? <Check size={15} aria-hidden /> : null}
                    </button>
                  ))}
                </div>
              </section>
            ) : tab === 'servicos' ? (
              <section className="se-section" aria-labelledby="ca-services">
                <h2 id="ca-services">
                  Serviços em destaque ({shown.length})
                  <HelpTip title="Como a tela inicial escolhe os serviços?">
                    Os fixados aparecem sempre, nesta ordem. Os sorteados mudam a cada visita, um de
                    cada categoria por vez. Arraste aqui ou direto na prévia ao lado. No celular
                    aparecem todos; em telas médias, só os 6 primeiros.
                  </HelpTip>
                </h2>
                <div className="se-home-tools">
                  <Button
                    variant="secondary"
                    size="sm"
                    isDisabled={value.services.length >= shown.length}
                    onPress={() => setSeed((current) => current + 1)}
                  >
                    <Shuffle size={15} aria-hidden /> Sortear de novo
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    isDisabled={!value.services.length}
                    onPress={() => pin([])}
                  >
                    <PinOff size={15} aria-hidden /> Soltar todos
                  </Button>
                </div>
                <ol className="se-featured se-home">
                  {shown.map((service, index) => {
                    const pinned = value.services.includes(service.id)
                    const open = swapping === service.id
                    const term = search.trim().toLocaleLowerCase('pt-BR')
                    return (
                      <li
                        key={service.id}
                        data-home-row={service.id}
                        className={dragging === service.id ? 'is-dragging' : undefined}
                      >
                        <button
                          type="button"
                          className="se-grip"
                          aria-label={`Mover ${service.name}: arraste ou use as setas`}
                          onPointerDown={(event) => {
                            event.preventDefault()
                            setDragging(service.id)
                          }}
                          onKeyDown={(event) => {
                            const step =
                              event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
                            const over = step ? shownIds[index + step] : undefined
                            if (!over) return
                            event.preventDefault()
                            moveTo(service.id, over)
                          }}
                        >
                          <GripVertical size={16} aria-hidden />
                        </button>
                        <span className="se-rank">{index + 1}</span>
                        <span className="se-service-name">
                          {service.name}
                          <small>
                            {pinned ? 'Fixado' : 'Sorteado'} · {service.category}
                          </small>
                        </span>
                        <Hint label={pinned ? 'Soltar (volta ao sorteio)' : 'Fixar nesta posição'}>
                          <Button
                            isIconOnly
                            size="sm"
                            variant={pinned ? 'secondary' : 'ghost'}
                            aria-pressed={pinned}
                            aria-label={pinned ? 'Soltar' : 'Fixar'}
                            onPress={() =>
                              pin(
                                pinned
                                  ? value.services.filter((id) => id !== service.id)
                                  : shownIds.slice(0, index + 1),
                              )
                            }
                          >
                            <Pin size={14} />
                          </Button>
                        </Hint>
                        <Hint label="Trocar por outro serviço">
                          <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            aria-label={`Trocar ${service.name}`}
                            aria-expanded={open}
                            onPress={() => (open ? setSwapping('') : swap(service.id))}
                          >
                            <RefreshCw size={14} />
                          </Button>
                        </Hint>
                        <Hint label="Tirar da tela inicial">
                          <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            aria-label={`Tirar ${service.name}`}
                            onPress={() => removeCard(service.id)}
                          >
                            <X size={15} />
                          </Button>
                        </Hint>
                        {open ? (
                          <div className="se-home-search">
                            <input
                              type="search"
                              autoFocus
                              value={search}
                              placeholder="Pesquisar serviço ou categoria"
                              aria-label="Pesquisar serviço"
                              onChange={(event) => setSearch(event.target.value)}
                            />
                            <ul>
                              {bookable
                                .filter(
                                  (item) =>
                                    item.id !== service.id &&
                                    `${item.name} ${item.category}`
                                      .toLocaleLowerCase('pt-BR')
                                      .includes(term),
                                )
                                .map((item) => (
                                  <li key={item.id}>
                                    <button
                                      type="button"
                                      onClick={() => replace(service.id, item.id)}
                                    >
                                      {item.name}
                                      <small>
                                        {item.category}
                                        {shownIds.includes(item.id) ? ' · já na tela' : ''}
                                      </small>
                                    </button>
                                  </li>
                                ))}
                            </ul>
                          </div>
                        ) : null}
                      </li>
                    )
                  })}
                </ol>
              </section>
            ) : (
              <section className="se-section" aria-labelledby="ca-photos">
                <h2 id="ca-photos">
                  Fotos dos serviços
                  <HelpTip title="A foto muda no site também?">
                    Sim. Cada serviço tem uma foto só, usada no site e na área do cliente. Sem foto,
                    aparece a ilustração da categoria.
                  </HelpTip>
                </h2>
                {[...new Set(data.services.map((service) => service.category))].map((category) => (
                  <div key={category} className="se-photo-group">
                    <h3>{category}</h3>
                    <ul className="se-service-photos">
                      {data.services
                        .filter((service) => service.category === category)
                        .map((service) => {
                          const assetId = photoOf(service.id)
                          const url = assetId ? photos.get(assetId) : undefined
                          const others = data.services.filter(
                            (item) => item.id !== service.id && photoOf(item.id),
                          )
                          return (
                            <li key={service.id}>
                              <span className="se-thumb">
                                {url ? (
                                  <Image src={url} alt="" width={52} height={52} unoptimized />
                                ) : (
                                  <ImageIcon size={18} aria-hidden />
                                )}
                              </span>
                              <span className="se-service-name">{service.name}</span>
                              <Button
                                size="sm"
                                variant="secondary"
                                isDisabled={busy !== ''}
                                onPress={() => {
                                  photoTarget.current = service.id
                                  photoInput.current?.click()
                                }}
                              >
                                <ImagePlus size={14} aria-hidden /> {url ? 'Trocar' : 'Foto'}
                              </Button>
                              {others.length ? (
                                <label className="se-copy" title="Copiar a foto de outro serviço">
                                  <Copy size={14} aria-hidden />
                                  <select
                                    value=""
                                    aria-label={`Copiar para ${service.name} a foto de outro serviço`}
                                    onChange={(event) => {
                                      const from = photoOf(event.target.value)
                                      if (from) setPhoto(service.id, from)
                                    }}
                                  >
                                    <option value="">Usar a foto de…</option>
                                    {others.map((item) => (
                                      <option key={item.id} value={item.id}>
                                        {item.name}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              ) : null}
                              {url ? (
                                <Hint label="Tirar a foto (volta a ilustração)">
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    aria-label={`Tirar foto de ${service.name}`}
                                    onPress={() => setPhoto(service.id, null)}
                                  >
                                    <Trash2 size={14} />
                                  </Button>
                                </Hint>
                              ) : null}
                            </li>
                          )
                        })}
                    </ul>
                  </div>
                ))}
              </section>
            )}
          </div>
          {notice ? (
            <p className={`se-notice is-${notice.kind}`} role="status">
              {notice.kind === 'ok' ? <Check size={16} aria-hidden /> : <X size={16} aria-hidden />}
              {notice.text}
            </p>
          ) : null}
          <footer className="se-panel-foot">
            <Button
              variant="ghost"
              isDisabled={!dirty || busy !== ''}
              onPress={() => {
                setValue(saved)
                setServicePhotos(savedPhotos)
                setNotice(null)
              }}
            >
              <RotateCcw size={15} aria-hidden /> Desfazer
            </Button>
            <Button onPress={() => void save()} isDisabled={!dirty || busy !== ''}>
              <Save size={15} aria-hidden /> {busy === 'saving' ? 'Salvando…' : 'Salvar'}
            </Button>
          </footer>
        </aside>
        {!open ? (
          <Button className="se-reopen" onPress={() => setOpen(true)}>
            <PanelRightOpen size={18} aria-hidden /> Editar
          </Button>
        ) : null}
      </div>
      <input
        ref={photoInput}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file && photoTarget.current) void uploadPhoto(file, photoTarget.current)
        }}
      />
    </div>
  )
}
