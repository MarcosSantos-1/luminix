'use client'

import { Button, Spinner } from '@heroui/react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Image as ImageIcon,
  ImagePlus,
  Monitor,
  Palette,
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
import { useClinicApi } from '@/components/manager/settings/clinic-api'
import { HelpTip, Hint } from '@/components/manager/settings/settings-kit'
import { SelectField } from '@/components/ui/fields'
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
type Projection = { clinic: Record<string, unknown> }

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
  const origin = publicSiteOrigin()
  const send = useCallback(
    (message: unknown) => frame.current?.contentWindow?.postMessage(message, origin),
    [origin],
  )
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return
      if ((event.data as { type?: string })?.type === 'luminix:client-preview-ready')
        setFrameReady(true)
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
  const byId = new Map((data?.services ?? []).map((service) => [service.id, service]))
  const patch = (next: Partial<ClientApp>) => {
    setValue((current) => current && { ...current, ...next })
    setNotice(null)
  }
  const move = (index: number, step: number) => {
    if (!value) return
    const list = [...value.services]
    ;[list[index], list[index + step]] = [list[index + step]!, list[index]!]
    patch({ services: list })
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
    <div className="se-shell" data-device={device} data-panel="open">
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
          <Hint label="Mostra outro sorteio dos serviços que não estão em destaque">
            <Button variant="ghost" onPress={() => setSeed((current) => current + 1)}>
              <Shuffle size={16} aria-hidden /> <span>Sortear de novo</span>
            </Button>
          </Hint>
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
          </div>
          <div className="se-panel-body">
            {loading ? (
              <div className="se-panel-loading" role="status">
                <Spinner aria-hidden /> Carregando suas informações…
              </div>
            ) : (
              <>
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

                <section className="se-section" aria-labelledby="ca-services">
                  <h2 id="ca-services">
                    Serviços em destaque ({value.services.length}/{clientHomeServicesMax})
                    <HelpTip title="Como a tela inicial escolhe os serviços?">
                      Os escolhidos aqui aparecem primeiro, nesta ordem. As vagas que sobrarem
                      mostram serviços sorteados a cada visita, um de cada categoria por vez.
                    </HelpTip>
                  </h2>
                  {value.services.length ? (
                    <ol className="se-featured">
                      {value.services.map((id, index) => (
                        <li key={id}>
                          <span className="se-rank">{index + 1}</span>
                          <span className="se-featured-name">{byId.get(id)?.name}</span>
                          <Hint label="Subir">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              aria-label="Subir"
                              isDisabled={index === 0}
                              onPress={() => move(index, -1)}
                            >
                              <ArrowUp size={15} />
                            </Button>
                          </Hint>
                          <Hint label="Descer">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              aria-label="Descer"
                              isDisabled={index === value.services.length - 1}
                              onPress={() => move(index, 1)}
                            >
                              <ArrowDown size={15} />
                            </Button>
                          </Hint>
                          <Hint label="Tirar dos destaques">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              aria-label="Tirar dos destaques"
                              onPress={() =>
                                patch({ services: value.services.filter((item) => item !== id) })
                              }
                            >
                              <X size={15} />
                            </Button>
                          </Hint>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="se-note">
                      Nenhum destaque: a tela inicial sorteia serviços de categorias diferentes.
                    </p>
                  )}
                  {value.services.length < clientHomeServicesMax && data.services.length ? (
                    <SelectField
                      label="Adicionar destaque"
                      value=""
                      placeholder="Escolha um serviço"
                      options={data.services
                        .filter(({ id }) => !value.services.includes(id))
                        .map((service) => ({
                          id: service.id,
                          label: `${service.name} · ${service.category}`,
                        }))}
                      onChange={(serviceId) => patch({ services: [...value.services, serviceId] })}
                    />
                  ) : null}
                </section>

                <section className="se-section" aria-labelledby="ca-photos">
                  <h2 id="ca-photos">
                    Fotos dos serviços
                    <HelpTip title="A foto muda no site também?">
                      Sim. Cada serviço tem uma foto só, usada no site e na área do cliente. Sem
                      foto, aparece a ilustração da categoria.
                    </HelpTip>
                  </h2>
                  <ul className="se-service-photos">
                    {data.services.map((service) => {
                      const assetId = servicePhotos.find(
                        (item) => item.serviceId === service.id,
                      )?.assetId
                      const url = assetId ? photos.get(assetId) : undefined
                      return (
                        <li key={service.id}>
                          <span className="se-thumb">
                            {url ? (
                              <Image src={url} alt="" width={52} height={52} unoptimized />
                            ) : (
                              <ImageIcon size={18} aria-hidden />
                            )}
                          </span>
                          <span className="se-service-name">
                            {service.name}
                            <small>{service.category}</small>
                          </span>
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
                          {url ? (
                            <Hint label="Tirar a foto (volta a ilustração)">
                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                aria-label={`Tirar foto de ${service.name}`}
                                onPress={() => {
                                  setServicePhotos((current) =>
                                    current.filter((item) => item.serviceId !== service.id),
                                  )
                                  setNotice(null)
                                }}
                              >
                                <Trash2 size={14} />
                              </Button>
                            </Hint>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              </>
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
