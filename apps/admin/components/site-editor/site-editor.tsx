'use client'

import { Button, Spinner } from '@heroui/react'
import { heroArts, heroBackgrounds, heroPairs, type HeroChoice } from '@luminix/contracts/hero-art'
import {
  isMainSiteLink,
  resolveSiteLinks,
  siteLinkKinds,
  type SiteLink,
} from '@luminix/contracts/site-links'
import { EmojiRow, LinksEditor, linkKeys } from './links-editor'
import { siteLayout, siteLayoutOptions, type SiteLayout } from '@luminix/contracts/site-layout'
import { showToast } from '@/components/ui/toast-notice'
import { ScheduleModal } from '@/components/manager/appointments/schedule-modal'
import { formatBrPhone, toE164Phone } from '@/lib/phone'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  AtSign,
  Globe,
  Plus,
  CalendarHeart,
  Check,
  Clock3,
  ExternalLink,
  Image as ImageIcon,
  ImagePlus,
  Images,
  LayoutTemplate,
  MapPin,
  MessageCircle,
  Monitor,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Save,
  Scissors,
  Smartphone,
  Flower2,
  Star,
  Trash2,
  Type,
} from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useClinicApi } from '@/components/manager/settings/clinic-api'
import { HelpTip, Hint } from '@/components/manager/settings/settings-kit'
import { publicSiteOrigin, publicSiteUrl } from '@/lib/public-site'
import { spaceThemes } from '@/lib/space-theme'
import { TextInputField } from '@/components/ui/fields'
import './site-editor.css'

export const heroOptions = {
  cabelo: 'Cabeleireiro feminino',
  barbearia: 'Barbearia',
  'estetica-avancada': 'Estética avançada',
  'estetica-facial': 'Estética facial',
  'estetica-corporal': 'Estética corporal',
  depilacao: 'Depilação',
  massoterapia: 'Massoterapia',
  quiropraxia: 'Quiropraxia',
  sobrancelhas: 'Sobrancelhas',
  cilios: 'Cílios',
  unhas: 'Nail design',
  tatuagem: 'Tatuagem',
  piercing: 'Piercing',
} as const
type HeroKey = keyof typeof heroOptions
const heroImages: Record<HeroKey, string> = {
  cabelo: '/clinic/demo-portrait.webp',
  barbearia: '/clinic/heroes/barbearia.webp',
  'estetica-avancada': '/clinic/heroes/estetica-avancada.webp',
  'estetica-facial': '/clinic/heroes/estetica-facial.webp',
  'estetica-corporal': '/clinic/heroes/estetica-corporal.webp',
  depilacao: '/clinic/heroes/depilacao.webp',
  massoterapia: '/clinic/heroes/massoterapia.webp',
  quiropraxia: '/clinic/heroes/massoterapia.webp',
  sobrancelhas: '/clinic/heroes/sobrancelhas-cilios.webp',
  cilios: '/clinic/heroes/sobrancelhas-cilios.webp',
  unhas: '/clinic/heroes/unhas.webp',
  tatuagem: '/clinic/heroes/tatuagem.webp',
  piercing: '/clinic/heroes/piercing.webp',
}

type Hidden = 'hours' | 'foundedYear' | 'app' | 'socials' | 'map' | 'code'
export type Showcase = {
  style: 'classic' | 'hair-salon' | 'standard' | 'links'
  /** "links" style: buttons in order, and the space's own background photo id ('' = none). */
  links: SiteLink[]
  linksBg: string
  /** "links" style: own photo on top ('' = the space's logo). */
  linksAvatar: string
  /** Page look (0085). */
  layout: SiteLayout
  heroCategory: HeroKey | ''
  /** Chosen hero background and illustration ids ('' = automatic). */
  hero: { bg: string; art: string }
  theme: string
  title: string
  subtitle: string
  featured: { serviceId: string }[]
  gallery: string[]
  servicePhotos: { serviceId: string; assetId: string }[]
  hidden: Hidden[]
}
type Publication = { enabled: boolean; address: boolean; contacts: boolean }
/** Fields of PUT /profile (the same data as Configurações → Dados do espaço). */
const profileKeys = [
  'name',
  'ownerName',
  'email',
  'phone',
  'whatsapp',
  'foundedYear',
  'instagram',
  'facebook',
  'website',
  'logoAssetId',
  'addressLine',
  'addressNumber',
  'addressDistrict',
  'addressNote',
  'city',
  'state',
  'postalCode',
] as const
type Profile = Record<(typeof profileKeys)[number], string>
const pickProfile = (raw: Record<string, unknown>): Profile =>
  Object.fromEntries(profileKeys.map((key) => [key, String(raw[key] ?? '')])) as Profile
export type ShowcaseResponse = {
  showcase: Partial<Omit<Showcase, 'hero' | 'links' | 'layout'>> & {
    layout?: SiteLayout

    links?: SiteLink[]

    hero?: HeroChoice
    featured?: { serviceId: string; assetId?: string }[]
  }
  initialHero: HeroKey | null
  services: { id: string; name: string; category: string | null }[]
  photos: { id: string; url: string }[]
}
type PublicService = { name: string; bookingMode?: string; isEvaluation?: boolean }
type PreviewClinic = Record<string, unknown> & {
  name: string
  theme: string
  services: { id: string; name: string; category: string; priceCents: number }[]
}
type PreviewResponse = { clinic: PreviewClinic; publication: Publication }

const tabs = [
  { id: 'cores', label: 'Estilo', icon: Palette },
  { id: 'capa', label: 'Capa', icon: LayoutTemplate },
  { id: 'info', label: 'Informações', icon: MapPin },
  { id: 'servicos', label: 'Serviços', icon: Scissors },
  { id: 'galeria', label: 'Galeria', icon: Images },
] as const
type Tab = (typeof tabs)[number]['id']
const sectionTab: Record<string, Tab> = {
  cover: 'capa',
  services: 'servicos',
  info: 'info',
  gallery: 'galeria',
}
const tabSection: Record<Tab, string> = {
  cores: 'cover',
  capa: 'cover',
  info: 'info',
  servicos: 'services',
  galeria: 'gallery',
}

const focusLabels = { top: 'Parte de cima', center: 'Meio', bottom: 'Parte de baixo' }
const weekdays = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
type HoursRow = { weekday: number; available: boolean; periods: { start: string; end: string }[] }
const pageStyles = [
  { id: 'classic', label: 'Automático', description: 'Escolhido pela capa' },
  { id: 'standard', label: 'Clássico', description: 'Simples e direto' },
  { id: 'hair-salon', label: 'Editorial', description: 'Letras grandes' },
  { id: 'links', label: 'Links', description: 'Estilo link na bio' },
] as const

export function normalize(data: ShowcaseResponse): Showcase {
  const active = new Set(data.services.map(({ id }) => id))
  const photos = new Map<string, string>()
  for (const { serviceId, assetId } of [
    ...(data.showcase.featured ?? []),
    ...(data.showcase.servicePhotos ?? []),
  ])
    if (assetId && active.has(serviceId)) photos.set(serviceId, assetId)
  return {
    style: data.showcase.style ?? 'classic',
    heroCategory:
      data.showcase.heroCategory ?? (data.showcase.style === 'hair-salon' ? 'cabelo' : ''),
    hero: { bg: data.showcase.hero?.bg ?? '', art: data.showcase.hero?.art ?? '' },
    links: resolveSiteLinks(data.showcase.links) as SiteLink[],
    linksBg: data.showcase.linksBg ?? '',
    linksAvatar: data.showcase.linksAvatar ?? '',
    layout: data.showcase.layout ?? {},
    theme: data.showcase.theme ?? '',
    title: data.showcase.title ?? '',
    subtitle: data.showcase.subtitle ?? '',
    featured: (data.showcase.featured ?? [])
      .filter(({ serviceId }) => active.has(serviceId))
      .map(({ serviceId }) => ({ serviceId })),
    gallery: data.showcase.gallery ?? [],
    servicePhotos: [...photos].map(([serviceId, assetId]) => ({ serviceId, assetId })),
    hidden: (data.showcase.hidden ?? []) as Hidden[],
  }
}

export function SiteEditor({
  clinic,
  backHref,
}: {
  clinic: { id: string; name: string; theme?: string }
  backHref: string
}) {
  const api = useClinicApi(clinic.id)
  const frame = useRef<HTMLIFrameElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const serviceInput = useRef<HTMLInputElement>(null)
  const photoTarget = useRef<string | null>(null)
  const [data, setData] = useState<ShowcaseResponse | null>(null)
  const [preview, setPreview] = useState<PreviewResponse | null>(null)
  const [loadError, setLoadError] = useState('')
  const [value, setValue] = useState<Showcase | null>(null)
  const [saved, setSaved] = useState<Showcase | null>(null)
  const [publication, setPublication] = useState<Publication | null>(null)
  const [savedPublication, setSavedPublication] = useState<Publication | null>(null)
  const [photos, setPhotos] = useState<Map<string, string>>(new Map())
  const [profile, setProfile] = useState<Profile | null>(null)
  const [savedProfile, setSavedProfile] = useState<Profile | null>(null)
  const [whatsappText, setWhatsappText] = useState('')
  const linksBgInput = useRef<HTMLInputElement>(null)
  const avatarInput = useRef<HTMLInputElement>(null)
  /** Button whose settings are open in "Botões da página". */
  const [openLink, setOpenLink] = useState<string | null>(null)
  const [publishing, setPublishing] = useState(false)
  // Read by the preview messages, which arrive outside React's render.
  const valueRef = useRef<Showcase | null>(null)
  // "Horários de funcionamento": the agenda's own editor, loaded on demand.
  type ScheduleProps = Parameters<typeof ScheduleModal>[0]
  const [schedule, setSchedule] = useState<{
    open: boolean
    loading: boolean
    data: {
      weeklyAvailability: ScheduleProps['weekly']
      professionals: ScheduleProps['professionals']
      professionalAvailability?: ScheduleProps['professionalAvailability']
      canManageHours?: boolean
      canManageVacations?: boolean
      canManageTeam?: boolean
      timezone: string
      location?: ScheduleProps['location']
    } | null
  }>({ open: false, loading: false, data: null })
  const [tab, setTab] = useState<Tab>('cores')
  const [open, setOpen] = useState(true)
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop')
  const [frameReady, setFrameReady] = useState(false)
  const [busy, setBusy] = useState<'' | 'saving' | 'uploading'>('')
  // Feedback is a toast now (top of the screen), not a ribbon inside the panel.
  const setNotice = (notice: { kind: 'ok' | 'error'; text: string } | null) => {
    if (notice) showToast(notice.text, notice.kind === 'ok' ? 'success' : 'error')
  }
  /** What is being uploaded right now, to show a spinner exactly where the photo goes. */
  const [uploading, setUploading] = useState<{ target: string; count: number } | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!api.ready) return
    let active = true
    void Promise.all([
      api.get<ShowcaseResponse>('showcase'),
      api.get<PreviewResponse>('showcase/preview'),
      api
        .get<{ profile: Record<string, unknown> | null }>('profile')
        .catch(() => ({ profile: null })),
    ])
      .then(([showcase, projection, account]) => {
        if (!active) return
        const normalized = normalize(showcase)
        setData(showcase)
        setPreview(projection)
        setValue(normalized)
        setSaved(normalized)
        setPublication(projection.publication)
        setSavedPublication(projection.publication)
        setPhotos(new Map(showcase.photos.map(({ id, url }) => [id, url])))
        const loaded = account.profile ? pickProfile(account.profile) : null
        setProfile(loaded)
        setSavedProfile(loaded)
        setWhatsappText(loaded ? formatBrPhone(loaded.whatsapp) : '')
        setLoadError('')
      })
      .catch(() => active && setLoadError('Não conseguimos abrir o editor agora.'))
    return () => {
      active = false
    }
  }, [api, retry])

  const profileDirty = JSON.stringify(profile) !== JSON.stringify(savedProfile)
  const dirty =
    JSON.stringify(value) !== JSON.stringify(saved) ||
    JSON.stringify(publication) !== JSON.stringify(savedPublication) ||
    profileDirty
  const whatsappInvalid = whatsappText.trim() !== '' && !toE164Phone(whatsappText)

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Same rules as the SQL projection, applied to unsaved choices.
  const previewClinic = useMemo(() => {
    if (!preview || !value || !publication || !data) return null
    const base = preview.clinic
    const servicePhotos = value.servicePhotos.flatMap(({ serviceId, assetId }) => {
      const photoUrl = photos.get(assetId)
      return photoUrl ? [{ serviceId, photoUrl }] : []
    })
    const photoFor = new Map(servicePhotos.map((item) => [item.serviceId, item.photoUrl]))
    return {
      ...base,
      name: value.title.trim() || clinic.name,
      theme: value.theme || clinic.theme || 'rosa',
      style: value.style,
      subtitle: value.subtitle.trim() || null,
      heroCategory: value.heroCategory || data.initialHero || null,
      hero: value.hero,
      hidden: value.hidden,
      featured: value.featured.map(({ serviceId }) => ({
        serviceId,
        photoUrl: photoFor.get(serviceId) ?? null,
      })),
      servicePhotos,
      gallery: value.gallery.flatMap((id) => photos.get(id) ?? []),
      links: value.links,
      linksBgUrl: value.linksBg ? (photos.get(value.linksBg) ?? null) : null,
      linksAvatarUrl: value.linksAvatar ? (photos.get(value.linksAvatar) ?? null) : null,
      layout: value.layout,
      foundedYear: profile ? Number(profile.foundedYear) || null : base.foundedYear,
      location: !publication.address
        ? null
        : profile
          ? profile.addressLine || profile.city
            ? {
                line: profile.addressLine || null,
                number: profile.addressNumber || null,
                district: profile.addressDistrict || null,
                city: profile.city || null,
                state: profile.state || null,
                postalCode: profile.postalCode || null,
              }
            : null
          : base.location,
      whatsapp: publication.contacts ? (profile ? profile.whatsapp || null : base.whatsapp) : null,
      instagram: publication.contacts
        ? profile
          ? profile.instagram || null
          : base.instagram
        : null,
      facebook: publication.contacts ? (profile ? profile.facebook || null : base.facebook) : null,
      website: publication.contacts ? (profile ? profile.website || null : base.website) : null,
    }
  }, [preview, value, publication, data, photos, profile, clinic.name, clinic.theme])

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
        section?: string
        action?: string
        target?: string
        index?: number
      }
      if (message?.type === 'luminix:link') {
        const current = valueRef.current
        if (!current) return
        const { action, target, index = -1 } = message
        if (target === 'featured' || target === 'gallery') {
          if (action === 'remove') {
            const key = target === 'featured' ? 'linksFeatured' : 'linksGallery'
            setValue({ ...current, layout: { ...current.layout, [key]: false } })
            showToast('Seção removida. Clique em Salvar para publicar.', 'success')
          } else {
            setTab(target === 'featured' ? 'servicos' : 'galeria')
            setOpen(true)
          }
          return
        }
        if (target === 'socials') {
          if (action === 'remove') {
            setValue({ ...current, hidden: [...new Set([...current.hidden, 'socials' as const])] })
            showToast('Ícones removidos. Clique em Salvar para publicar.', 'success')
          } else {
            setTab('info')
            setOpen(true)
          }
          return
        }
        const link = current.links[index]
        if (!link) return
        if (action === 'remove') {
          if (link.kind === 'client') return
          setOpenLink(null)
          setValue({ ...current, links: current.links.filter((_, at) => at !== index) })
          showToast('Botão removido. Clique em Salvar para publicar.', 'success')
          return
        }
        setTab('capa')
        setOpen(true)
        setOpenLink(linkKeys(current.links)[index])
        return
      }
      if (message?.type === 'luminix:preview-ready') setFrameReady(true)
      if (message?.type === 'luminix:focus' && message.section && sectionTab[message.section]) {
        setTab(sectionTab[message.section])
        setOpen(true)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [origin])
  useEffect(() => {
    valueRef.current = value
  }, [value])
  useEffect(() => {
    if (frameReady && previewClinic) send({ type: 'luminix:preview', clinic: previewClinic })
  }, [frameReady, previewClinic, send])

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

  const patch = (next: Partial<Showcase>) => {
    setValue((current) => current && { ...current, ...next })
    setNotice(null)
  }
  const goTo = (next: Tab) => {
    setTab(next)
    setOpen(true)
    send({ type: 'luminix:scroll', section: tabSection[next] })
  }

  async function uploadFiles(files: File[], serviceId?: string) {
    if (!value) return
    if (!serviceId && value.gallery.length + files.length > 24) {
      setNotice({ kind: 'error', text: 'A galeria aceita até 24 fotos.' })
      return
    }
    setBusy('uploading')
    setUploading({ target: serviceId ?? 'gallery', count: files.length })
    try {
      for (const [index, file] of files.entries()) {
        const asset = await api.upload('public_photo', file)
        setPhotos((current) => new Map(current).set(asset.id, asset.url))
        setValue(
          (current) =>
            current &&
            (serviceId
              ? {
                  ...current,
                  servicePhotos: [
                    ...current.servicePhotos.filter((item) => item.serviceId !== serviceId),
                    { serviceId, assetId: asset.id },
                  ],
                }
              : { ...current, gallery: [...current.gallery, asset.id] }),
        )
        setUploading({ target: serviceId ?? 'gallery', count: files.length - index - 1 })
      }
      setNotice({
        kind: 'ok',
        text:
          files.length > 1
            ? `${files.length} fotos enviadas! Clique em Salvar para publicar.`
            : 'Foto enviada! Clique em Salvar para publicar.',
      })
    } catch (cause) {
      setNotice({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Não foi possível enviar a foto.',
      })
    } finally {
      setBusy('')
      setUploading(null)
    }
  }

  /** "Site no ar" in the header applies at once, apart from the other unsaved changes. */
  async function toggleOnline(enabled: boolean) {
    if (!savedPublication) return
    setPublishing(true)
    try {
      const next = { ...savedPublication, enabled }
      await api.put('publication', next)
      setSavedPublication(next)
      setPublication((current) => current && { ...current, enabled })
      setNotice({ kind: 'ok', text: enabled ? 'Seu site está no ar!' : 'Site fora do ar.' })
    } catch {
      setNotice({ kind: 'error', text: 'Não foi possível mudar agora. Tente de novo.' })
    } finally {
      setPublishing(false)
    }
  }

  async function save() {
    if (!value || !publication) return
    if (
      value.links.some((item) => item.kind === 'custom' && !/^https?:\/\/\S+$/.test(item.url ?? ''))
    ) {
      setTab('capa')
      const broken = value.links.findIndex(
        (item) => item.kind === 'custom' && !/^https?:\/\/\S+$/.test(item.url ?? ''),
      )
      setOpenLink(linkKeys(value.links)[broken])
      setNotice({
        kind: 'error',
        text: 'Complete o endereço (https://…) dos links personalizados.',
      })
      return
    }
    if (whatsappInvalid) {
      setTab('info')
      setNotice({ kind: 'error', text: 'Confira o WhatsApp: use DDD + número.' })
      return
    }
    setBusy('saving')
    setNotice(null)
    try {
      await api.put('showcase', {
        ...value,
        title: value.title.trim(),
        subtitle: value.subtitle.trim(),
        links: value.links.map(({ kind, label, url, color, effect, compact }) => ({
          kind,
          label: label.trim() || siteLinkKinds.find((item) => item.kind === kind)?.label || 'Link',
          ...(kind === 'custom' ? { url } : {}),
          ...(color ? { color } : {}),
          ...(effect ? { effect } : {}),
          ...(compact && !isMainSiteLink(kind) ? { compact } : {}),
        })),
      })
      if (JSON.stringify(publication) !== JSON.stringify(savedPublication))
        await api.put('publication', publication)
      if (profile && profileDirty) {
        await api.put('profile', { ...profile, state: profile.state.toUpperCase() })
        setSavedProfile(profile)
      }
      setSaved(value)
      setSavedPublication(publication)
      setNotice({
        kind: 'ok',
        text: publication.enabled
          ? 'Pronto! Seu site foi atualizado.'
          : 'Salvo! Seu site ainda está fora do ar.',
      })
    } catch {
      setNotice({
        kind: 'error',
        text: 'Não foi possível salvar. Confira a internet e tente de novo.',
      })
    } finally {
      setBusy('')
    }
  }

  const loading = !value || !data || !publication
  const suggestedPair =
    value && data ? heroPairs[value.heroCategory || data.initialHero || ''] : null
  const soloBackground = Boolean(
    value && heroBackgrounds.find((item) => item.id === value.hero.bg)?.solo,
  )

  async function uploadLinksBg(file: File) {
    setBusy('uploading')
    setUploading({ target: 'linksBg', count: 1 })
    try {
      const asset = await api.upload('public_photo', file)
      setPhotos((current) => new Map(current).set(asset.id, asset.url))
      setValue(
        (current) =>
          current && {
            ...current,
            linksBg: asset.id,
            layout: { ...current.layout, bgFit: 'split' },
          },
      )
      setNotice({
        kind: 'ok',
        text: 'Foto enviada! Clique em Salvar para publicar.',
      })
    } catch (cause) {
      setNotice({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Não foi possível enviar a foto.',
      })
    } finally {
      setBusy('')
      setUploading(null)
    }
  }
  async function uploadAvatar(file: File) {
    setBusy('uploading')
    setUploading({ target: 'avatar', count: 1 })
    try {
      const asset = await api.upload('public_photo', file)
      setPhotos((current) => new Map(current).set(asset.id, asset.url))
      setValue((current) => current && { ...current, linksAvatar: asset.id })
      setNotice({ kind: 'ok', text: 'Foto enviada! Clique em Salvar para publicar.' })
    } catch (cause) {
      setNotice({
        kind: 'error',
        text: cause instanceof Error ? cause.message : 'Não foi possível enviar a foto.',
      })
    } finally {
      setBusy('')
      setUploading(null)
    }
  }
  async function openHours() {
    if (schedule.data) return setSchedule({ ...schedule, open: true })
    setSchedule({ ...schedule, loading: true })
    try {
      const today = new Date()
      const data = await api.get<NonNullable<typeof schedule.data>>('agenda', {
        from: new Date(today.getTime() - 86_400_000).toISOString(),
        to: new Date(today.getTime() + 8 * 86_400_000).toISOString(),
      })
      setSchedule({ open: true, loading: false, data })
    } catch {
      setSchedule({ open: false, loading: false, data: null })
      setNotice({ kind: 'error', text: 'Não foi possível abrir os horários agora.' })
    }
  }
  async function hoursSaved(message: string) {
    setNotice({ kind: 'ok', text: message || 'Horários salvos!' })
    setSchedule((current) => ({ ...current, data: null }))
    try {
      const projection = await api.get<PreviewResponse>('showcase/preview')
      setPreview(projection)
    } catch {
      // The preview keeps the old hours until the next visit.
    }
  }
  const changeWhatsapp = (text: string) => {
    const formatted = formatBrPhone(text)
    setWhatsappText(formatted)
    setProfile((current) => current && { ...current, whatsapp: toE164Phone(formatted) })
  }
  const setLayout = (next: Partial<SiteLayout>) =>
    value && patch({ layout: { ...value.layout, ...next } })
  const look = siteLayout(value?.layout)
  const serviceName = (id: string) => data?.services.find((service) => service.id === id)?.name
  const toggleHidden = (key: Hidden, visible: boolean) =>
    value &&
    patch({
      hidden: visible ? value.hidden.filter((item) => item !== key) : [...value.hidden, key],
    })

  return (
    <div className="se-shell" data-device={device} data-panel={open ? 'open' : 'closed'}>
      <header className="se-topbar">
        <Link className="se-back" href={backHref}>
          <ArrowLeft size={18} aria-hidden /> <span>Voltar ao painel</span>
        </Link>
        <div className="se-title">
          <strong>Editar site público</strong>
        </div>
        <div className="se-actions">
          {savedPublication ? (
            <div className={`se-online${savedPublication.enabled ? ' is-on' : ''}`}>
              {publishing ? <Spinner size="sm" aria-hidden /> : null}
              <span>{savedPublication.enabled ? 'Site no ar' : 'Fora do ar'}</span>
              <Switch
                checked={savedPublication.enabled}
                disabled={publishing}
                label="Site no ar"
                onChange={(enabled) => void toggleOnline(enabled)}
              />
            </div>
          ) : null}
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
          {preview && savedPublication?.enabled ? (
            <Hint label="Abre o site publicado em outra aba">
              <a
                className="se-link"
                href={publicSiteUrl(String(preview.clinic.slug ?? ''))}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} aria-hidden /> <span>Ver site</span>
              </a>
            </Hint>
          ) : null}
          {dirty ? (
            <Hint label="Desfazer o que ainda não foi salvo">
              <Button
                isIconOnly
                variant="ghost"
                aria-label="Desfazer alterações"
                isDisabled={busy !== ''}
                onPress={() => {
                  setValue(saved)
                  setPublication(savedPublication)
                  setProfile(savedProfile)
                  setWhatsappText(savedProfile ? formatBrPhone(savedProfile.whatsapp) : '')
                  setOpenLink(null)
                }}
              >
                <RotateCcw size={17} aria-hidden />
              </Button>
            </Hint>
          ) : null}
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
            src={`${origin}/c/previa`}
            title="Prévia do seu site"
          />
          {!frameReady || loading ? (
            <div className="se-frame-loading" role="status">
              <Spinner aria-hidden /> Carregando a prévia do seu site…
            </div>
          ) : null}
          <p className="se-frame-hint">
            <Flower2 size={14} aria-hidden /> Clique em qualquer parte do site para editar
          </p>
        </div>

        <aside className="se-panel" aria-label="Painel de edição">
          <div className="se-panel-head">
            <strong>O que você quer mudar?</strong>
            <Hint label={open ? 'Esconder o painel' : 'Mostrar o painel'}>
              <Button
                isIconOnly
                variant="ghost"
                aria-label={open ? 'Esconder o painel' : 'Mostrar o painel'}
                onPress={() => setOpen(!open)}
              >
                {open ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
              </Button>
            </Hint>
          </div>
          <nav className="se-tabs" aria-label="Partes do site">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className="se-tab"
                aria-current={tab === id ? 'true' : undefined}
                onClick={() => goTo(id)}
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
              <section className="se-section" aria-labelledby="se-colors">
                <h2 id="se-colors">
                  Formato da página
                  <HelpTip title="Qual formato escolher?">
                    Os formatos completos mostram capa, serviços, informações e galeria. “Links” é
                    uma página curta, estilo link na bio, com botões para o que importa.
                  </HelpTip>
                </h2>
                <div className="se-styles" role="radiogroup" aria-label="Formato da página">
                  {pageStyles.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={value.style === item.id}
                      className="se-style"
                      onClick={() => patch({ style: item.id })}
                    >
                      <span className={`se-style-art is-${item.id}`} aria-hidden>
                        <i />
                        <i />
                        <i />
                        <i />
                      </span>
                      <strong>{item.label}</strong>
                      <small>{item.description}</small>
                      <span className="se-check" aria-hidden>
                        <Check size={12} strokeWidth={3} />
                      </span>
                    </button>
                  ))}
                </div>
                {value.style !== 'links' ? (
                  <>
                    <h2>
                      Fundo da página
                      <HelpTip title="O que muda no “Todo preto”?">
                        Serviços, galeria e rodapé ficam sobre fundo preto, com textos claros. A
                        capa continua com o fundo e as cores que você escolheu.
                      </HelpTip>
                    </h2>
                    <OptionCards
                      label="Fundo da página"
                      options={siteLayoutOptions.surface}
                      value={look.surface}
                      onChange={(surface) => setLayout({ surface })}
                      art={(id) => <span className={`se-surface is-${id}`} />}
                      columns={2}
                    />
                  </>
                ) : null}
                <h2>
                  Cores do site
                  <HelpTip title="As cores mudam o painel também?">
                    Não. Estas cores valem só para o site público. “Mesmas do painel” acompanha o
                    tema que você usa na gestão.
                  </HelpTip>
                </h2>
                <div className="se-themes">
                  <button
                    type="button"
                    className="se-theme"
                    aria-pressed={value.theme === ''}
                    onClick={() => patch({ theme: '' })}
                  >
                    <span className="se-swatch is-auto" aria-hidden />
                    <span>Mesmas do painel</span>
                    <span className="se-check" aria-hidden>
                      <Check size={12} strokeWidth={3} />
                    </span>
                  </button>
                  {spaceThemes.map((theme) => (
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
                          background: `linear-gradient(135deg, ${theme.dark}, ${theme.light})`,
                        }}
                        aria-hidden
                      />
                      <span>{theme.label}</span>
                      <span className="se-check" aria-hidden>
                        <Check size={12} strokeWidth={3} />
                      </span>
                    </button>
                  ))}
                </div>
                <h2>
                  Fonte dos títulos
                  <HelpTip title="Muda o texto todo?">
                    Muda os títulos (nome do espaço e das seções). O texto corrido continua igual,
                    para ficar fácil de ler.
                  </HelpTip>
                </h2>
                <OptionCards
                  label="Fonte dos títulos"
                  options={siteLayoutOptions.font}
                  value={look.font}
                  onChange={(font) => setLayout({ font })}
                  art={(id) => <span className={`se-font is-${id}`}>Aa</span>}
                />
                <h2>Cantos</h2>
                <OptionCards
                  label="Cantos"
                  options={siteLayoutOptions.radius}
                  value={look.radius}
                  onChange={(radius) => setLayout({ radius })}
                  art={(id) => <span className={`se-corner is-${id}`} />}
                />
                {value.style === 'links' ? (
                  <>
                    <h2>Estilo dos botões</h2>
                    <OptionCards
                      label="Estilo dos botões"
                      options={siteLayoutOptions.buttons}
                      value={look.buttons}
                      onChange={(buttons) => setLayout({ buttons })}
                      art={(id) => <span className={`se-btn is-${id}`} />}
                    />
                  </>
                ) : null}
              </section>
            ) : tab === 'capa' ? (
              <section className="se-section" aria-labelledby="se-cover">
                <h2 id="se-cover">
                  <Type size={17} aria-hidden /> Textos da capa
                </h2>
                <TextInputField
                  label="Nome que aparece no site"
                  value={value.title}
                  maxLength={100}
                  placeholder={clinic.name}
                  description="Deixe vazio para usar o nome do espaço. Emojis são bem-vindos."
                  onChange={(title) => patch({ title })}
                />
                <TextInputField
                  label="Frase de apresentação"
                  value={value.subtitle}
                  maxLength={120}
                  placeholder="Ex.: Cuidado e beleza feitos para você 💖"
                  description={`${value.subtitle.length}/120 caracteres`}
                  onChange={(subtitle) => patch({ subtitle })}
                />
                <EmojiRow
                  label="Adicionar emoji à frase"
                  disabled={value.subtitle.length > 116}
                  onPick={(emoji) => patch({ subtitle: `${value.subtitle}${emoji}` })}
                />

                {value.style === 'links' ? (
                  <>
                    <h2>
                      <ImageIcon size={17} aria-hidden /> Foto do topo
                    </h2>
                    <div className="se-avatar" role="radiogroup" aria-label="Foto do topo">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!value.linksAvatar}
                        onClick={() => patch({ linksAvatar: '' })}
                      >
                        <span>
                          {preview?.clinic.logoUrl ? (
                            <Image
                              src={String(preview.clinic.logoUrl)}
                              alt=""
                              width={56}
                              height={56}
                              unoptimized
                            />
                          ) : (
                            clinic.name.slice(0, 1)
                          )}
                        </span>
                        Logo do espaço
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={Boolean(value.linksAvatar)}
                        disabled={busy !== ''}
                        onClick={() => avatarInput.current?.click()}
                      >
                        <span>
                          {uploading?.target === 'avatar' ? (
                            <Spinner size="sm" />
                          ) : photos.get(value.linksAvatar) ? (
                            <Image
                              src={photos.get(value.linksAvatar)!}
                              alt=""
                              width={56}
                              height={56}
                              unoptimized
                            />
                          ) : (
                            <ImagePlus size={20} />
                          )}
                        </span>
                        {value.linksAvatar ? 'Trocar foto' : 'Enviar outra foto'}
                      </button>
                    </div>
                    <h2>Botões principais</h2>
                    <OptionCards
                      label="Botões principais"
                      options={siteLayoutOptions.linksMain}
                      value={look.linksMain}
                      onChange={(linksMain) => setLayout({ linksMain })}
                      columns={2}
                    />
                    {value.links.some((item) => item.compact) ? (
                      <>
                        <h2>Botões só com ícone</h2>
                        <OptionCards
                          label="Tamanho dos ícones"
                          options={siteLayoutOptions.iconSize}
                          value={look.iconSize}
                          onChange={(iconSize) => setLayout({ iconSize })}
                          columns={2}
                        />
                        <OptionCards
                          label="Formato dos ícones"
                          options={siteLayoutOptions.iconStyle}
                          value={look.iconStyle}
                          onChange={(iconStyle) => setLayout({ iconStyle })}
                          columns={2}
                        />
                      </>
                    ) : null}
                    <LinksEditor
                      links={value.links}
                      onChange={(links) => patch({ links })}
                      open={openLink}
                      onOpen={setOpenLink}
                      origin={origin}
                      contacts={
                        profile
                          ? {
                              whatsapp: whatsappText,
                              whatsappError: whatsappInvalid ? 'Use DDD + número.' : undefined,
                              instagram: profile.instagram,
                              facebook: profile.facebook,
                              website: profile.website,
                              onWhatsapp: changeWhatsapp,
                              onSocial: (kind, text) => setProfile({ ...profile, [kind]: text }),
                            }
                          : null
                      }
                      contactsHidden={!publication.contacts}
                      onShowContacts={() => setPublication({ ...publication, contacts: true })}
                      hasEvaluation={Boolean(
                        (preview?.clinic.services as PublicService[] | undefined)?.some(
                          (service) =>
                            service.bookingMode !== 'manual_release' &&
                            (service.isEvaluation || /avalia|consulta/i.test(service.name)),
                        ),
                      )}
                      hasAddress={Boolean(
                        publication.address && (profile?.addressLine || profile?.city),
                      )}
                      onGoTo={goTo}
                    />
                  </>
                ) : null}

                <h2>
                  <Images size={17} aria-hidden /> Fundo
                  <HelpTip title="Como funciona o fundo?">
                    O fundo cobre toda a largura da capa. Alguns fundos já têm uma pessoa na foto;
                    com eles, a capa fica sem ilustração.
                  </HelpTip>
                </h2>
                {suggestedPair && value.style !== 'links' ? (
                  <button
                    type="button"
                    className="se-pair"
                    onClick={() => patch({ hero: { ...suggestedPair } })}
                  >
                    <Star size={15} aria-hidden />
                    <span>
                      <strong>Usar a combinação sugerida</strong>
                      <small>Fundo e ilustração escolhidos para o seu tipo de espaço</small>
                    </span>
                  </button>
                ) : null}
                <div className="se-hero-bgs">
                  <button
                    type="button"
                    className="se-hero-bg is-none"
                    aria-pressed={value.hero.bg === '' && !value.linksBg}
                    onClick={() => patch({ hero: { ...value.hero, bg: '' }, linksBg: '' })}
                  >
                    <span>Sem fundo</span>
                    <span className="se-check" aria-hidden>
                      <Check size={12} strokeWidth={3} />
                    </span>
                  </button>
                  {value.style === 'links' ? (
                    <button
                      type="button"
                      className="se-hero-bg is-upload"
                      aria-pressed={Boolean(value.linksBg)}
                      disabled={busy !== ''}
                      onClick={() => linksBgInput.current?.click()}
                    >
                      {value.linksBg && photos.get(value.linksBg) ? (
                        <Image
                          src={photos.get(value.linksBg)!}
                          alt="Sua foto de fundo"
                          width={200}
                          height={80}
                          unoptimized
                        />
                      ) : null}
                      <span>
                        {uploading?.target === 'linksBg' ? (
                          <Spinner size="sm" />
                        ) : (
                          <ImagePlus size={16} />
                        )}
                        {value.linksBg ? 'Trocar sua foto' : 'Enviar sua foto'}
                      </span>
                      <span className="se-check" aria-hidden>
                        <Check size={12} strokeWidth={3} />
                      </span>
                    </button>
                  ) : null}
                  {heroBackgrounds.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="se-hero-bg"
                      aria-pressed={!value.linksBg && value.hero.bg === item.id}
                      title={item.label}
                      onClick={() =>
                        patch({
                          hero: { bg: item.id, art: item.solo ? '' : value.hero.art },
                          linksBg: '',
                        })
                      }
                    >
                      <Image
                        src={`${origin}/clinic/hero-bg/${item.id}.webp`}
                        alt={item.label}
                        width={200}
                        height={80}
                        unoptimized
                      />
                      {item.solo ? <em>Sem ilustração</em> : null}
                      <span className="se-check" aria-hidden>
                        <Check size={12} strokeWidth={3} />
                      </span>
                    </button>
                  ))}
                </div>

                {value.style === 'links' && (value.linksBg || value.hero.bg) ? (
                  <>
                    <h2>
                      Ajuste da foto
                      <HelpTip title="Qual ajuste usar?">
                        “Ao lado” põe a foto ao lado dos botões no computador e, no celular,
                        preenche a tela. “Preencher” cobre a tela toda e “Desfocada” deixa o fundo
                        suave.
                      </HelpTip>
                    </h2>
                    <OptionCards
                      label="Ajuste da foto"
                      options={siteLayoutOptions.bgFit}
                      value={look.bgFit}
                      onChange={(bgFit) => setLayout({ bgFit })}
                      art={(id) => <span className={`se-fit is-${id}`} />}
                    />
                    {value.linksBg && look.bgFit !== 'blur' ? (
                      <div className="se-focus" role="radiogroup" aria-label="Enquadramento">
                        <span>Se a foto for cortada, manter visível:</span>
                        {siteLayoutOptions.bgFocus.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={look.bgFocus === item.id}
                            onClick={() => setLayout({ bgFocus: item.id })}
                          >
                            {focusLabels[item.id]}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : null}
                {value.style === 'links' ? (
                  <>
                    <h2>Abaixo dos botões</h2>
                    <InfoCard
                      icon={<Star size={18} />}
                      title="Destaques"
                      description="Carrossel com os serviços em destaque."
                      checked={look.linksFeatured}
                      onToggle={(linksFeatured) => setLayout({ linksFeatured })}
                    />
                    <InfoCard
                      icon={<Images size={18} />}
                      title="Galeria"
                      description="Prévia das fotos do espaço."
                      checked={look.linksGallery}
                      onToggle={(linksGallery) => setLayout({ linksGallery })}
                    />
                  </>
                ) : (
                  <>
                    <h2>
                      <ImageIcon size={17} aria-hidden /> Ilustração principal
                      <HelpTip title="O que é a ilustração?">
                        É a imagem grande ao lado do nome, apoiada nas ondas da capa. “Automática”
                        usa a sugestão pelos serviços que você cadastrou.
                      </HelpTip>
                    </h2>
                    {soloBackground ? (
                      <p className="se-callout">
                        O fundo escolhido já tem uma pessoa na foto, então a capa fica sem
                        ilustração. Escolha outro fundo para voltar a usar uma.
                      </p>
                    ) : null}
                    <div className={`se-heroes${soloBackground ? ' is-disabled' : ''}`}>
                      <button
                        type="button"
                        className="se-hero"
                        disabled={soloBackground}
                        aria-pressed={!value.hero.art && value.heroCategory === ''}
                        onClick={() =>
                          patch({ heroCategory: '', hero: { ...value.hero, art: '' } })
                        }
                      >
                        <span className="se-hero-thumb">
                          {data.initialHero ? (
                            <Image
                              src={`${origin}${heroImages[data.initialHero]}`}
                              alt=""
                              width={120}
                              height={120}
                              unoptimized
                            />
                          ) : (
                            <span className="se-hero-letter">{clinic.name.slice(0, 1)}</span>
                          )}
                        </span>
                        <span>
                          <Star size={12} aria-hidden /> Automática
                        </span>
                        <span className="se-check" aria-hidden>
                          <Check size={12} strokeWidth={3} />
                        </span>
                      </button>
                      {heroArts.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="se-hero is-cutout"
                          disabled={soloBackground}
                          aria-pressed={value.hero.art === item.id}
                          onClick={() => patch({ hero: { ...value.hero, art: item.id } })}
                        >
                          <span className="se-hero-thumb">
                            <Image
                              src={`${origin}/clinic/hero-art/${item.id}.webp`}
                              alt=""
                              width={120}
                              height={120}
                              unoptimized
                            />
                          </span>
                          <span>{item.label}</span>
                          <span className="se-check" aria-hidden>
                            <Check size={12} strokeWidth={3} />
                          </span>
                        </button>
                      ))}
                      {(Object.keys(heroOptions) as HeroKey[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          className="se-hero"
                          disabled={soloBackground}
                          aria-pressed={!value.hero.art && value.heroCategory === key}
                          onClick={() =>
                            patch({ heroCategory: key, hero: { ...value.hero, art: '' } })
                          }
                        >
                          <span className="se-hero-thumb">
                            <Image
                              src={`${origin}${heroImages[key]}`}
                              alt=""
                              width={120}
                              height={120}
                              unoptimized
                            />
                          </span>
                          <span>{heroOptions[key]}</span>
                          <span className="se-check" aria-hidden>
                            <Check size={12} strokeWidth={3} />
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </section>
            ) : tab === 'info' ? (
              <section className="se-section" aria-labelledby="se-info">
                <h2 id="se-info">
                  Tudo o que aparece no site
                  <HelpTip title="Posso esconder e mostrar depois?">
                    Pode, quantas vezes quiser. Desligar só tira a informação do site; nada é
                    apagado do seu cadastro. Os dados são os mesmos de Configurações → Dados do
                    espaço.
                  </HelpTip>
                </h2>
                <InfoCard
                  icon={<MessageCircle size={18} />}
                  title="WhatsApp e redes sociais"
                  description="Botões de contato, ícones e links da página."
                  checked={publication.contacts}
                  onToggle={(contacts) => setPublication({ ...publication, contacts })}
                >
                  {profile ? (
                    <div className="se-fields">
                      <TextInputField
                        label="WhatsApp"
                        type="tel"
                        inputMode="tel"
                        value={whatsappText}
                        placeholder="(11) 99999-9999"
                        error={whatsappInvalid ? 'Use DDD + número.' : undefined}
                        prefix={<MessageCircle size={15} aria-hidden />}
                        onChange={changeWhatsapp}
                      />
                      <TextInputField
                        label="Instagram"
                        value={profile.instagram}
                        maxLength={120}
                        placeholder="@seuespaco"
                        prefix={<AtSign size={15} aria-hidden />}
                        onChange={(instagram) => setProfile({ ...profile, instagram })}
                      />
                      <TextInputField
                        label="Facebook"
                        value={profile.facebook}
                        maxLength={300}
                        placeholder="facebook.com/seuespaco"
                        prefix={<Globe size={15} aria-hidden />}
                        onChange={(facebook) => setProfile({ ...profile, facebook })}
                      />
                      <TextInputField
                        label="Site"
                        type="url"
                        value={profile.website}
                        maxLength={300}
                        placeholder="seuespaco.com.br"
                        prefix={<Globe size={15} aria-hidden />}
                        onChange={(website) => setProfile({ ...profile, website })}
                      />
                    </div>
                  ) : null}
                  <SubToggle
                    label="Ícones das redes na capa"
                    checked={!value.hidden.includes('socials')}
                    onChange={(visible) => toggleHidden('socials', visible)}
                  />
                </InfoCard>
                <InfoCard
                  icon={<MapPin size={18} />}
                  title="Endereço e mapa"
                  description="Onde fica o espaço, com o botão do Google Maps."
                  checked={publication.address}
                  onToggle={(address) => setPublication({ ...publication, address })}
                >
                  {profile ? (
                    <div className="se-fields is-address">
                      <TextInputField
                        label="CEP"
                        inputMode="numeric"
                        value={profile.postalCode}
                        maxLength={9}
                        placeholder="00000-000"
                        onChange={(postalCode) =>
                          setProfile({
                            ...profile,
                            postalCode: postalCode
                              .replace(/\D/g, '')
                              .slice(0, 8)
                              .replace(/^(\d{5})(\d)/, '$1-$2'),
                          })
                        }
                      />
                      <TextInputField
                        label="Rua"
                        value={profile.addressLine}
                        maxLength={240}
                        className="is-wide"
                        onChange={(addressLine) => setProfile({ ...profile, addressLine })}
                      />
                      <TextInputField
                        label="Número"
                        value={profile.addressNumber}
                        maxLength={20}
                        onChange={(addressNumber) => setProfile({ ...profile, addressNumber })}
                      />
                      <TextInputField
                        label="Bairro"
                        value={profile.addressDistrict}
                        maxLength={120}
                        className="is-wide"
                        onChange={(addressDistrict) => setProfile({ ...profile, addressDistrict })}
                      />
                      <TextInputField
                        label="Cidade"
                        value={profile.city}
                        maxLength={120}
                        className="is-wide"
                        onChange={(city) => setProfile({ ...profile, city })}
                      />
                      <TextInputField
                        label="UF"
                        value={profile.state}
                        maxLength={2}
                        placeholder="SP"
                        onChange={(state) =>
                          setProfile({
                            ...profile,
                            state: state.replace(/[^a-zA-Z]/g, '').toUpperCase(),
                          })
                        }
                      />
                      <TextInputField
                        label="Complemento ou referência"
                        value={profile.addressNote}
                        maxLength={240}
                        className="is-full"
                        placeholder="Ex.: sala 12, ao lado da farmácia"
                        onChange={(addressNote) => setProfile({ ...profile, addressNote })}
                      />
                    </div>
                  ) : null}
                  <SubToggle
                    label="Minimapa na página"
                    checked={!value.hidden.includes('map')}
                    onChange={(visible) => toggleHidden('map', visible)}
                  />
                </InfoCard>
                <InfoCard
                  icon={<Clock3 size={18} />}
                  title="Horários de funcionamento"
                  description="Os mesmos horários da agenda online."
                  checked={!value.hidden.includes('hours')}
                  onToggle={(visible) => toggleHidden('hours', visible)}
                >
                  <dl className="se-hours">
                    {weekdays.map((name, weekday) => {
                      const day = (preview?.clinic.hours as HoursRow[] | undefined)?.find(
                        (item) => item.weekday === weekday,
                      )
                      return (
                        <div key={name} className={day?.available ? '' : 'is-closed'}>
                          <dt>{name}</dt>
                          <dd>
                            {day?.available && day.periods.length
                              ? day.periods
                                  .map((period) => `${period.start}–${period.end}`)
                                  .join(' · ')
                              : 'Fechado'}
                          </dd>
                        </div>
                      )
                    })}
                  </dl>
                  <Button
                    variant="secondary"
                    className="se-card-action"
                    isDisabled={schedule.loading}
                    onPress={() => void openHours()}
                  >
                    {schedule.loading ? <Spinner size="sm" /> : <Clock3 size={15} aria-hidden />}
                    {schedule.loading ? 'Abrindo…' : 'Editar horários'}
                  </Button>
                </InfoCard>
                <InfoCard
                  icon={<CalendarHeart size={18} />}
                  title="Ano de fundação"
                  description="Aparece como “Desde …” na capa."
                  checked={!value.hidden.includes('foundedYear')}
                  onToggle={(visible) => toggleHidden('foundedYear', visible)}
                >
                  {profile ? (
                    <TextInputField
                      label="Ano"
                      inputMode="numeric"
                      value={profile.foundedYear}
                      maxLength={4}
                      placeholder="2020"
                      onChange={(year) =>
                        setProfile({ ...profile, foundedYear: year.replace(/\D/g, '') })
                      }
                    />
                  ) : null}
                </InfoCard>
                <InfoCard
                  icon={<Smartphone size={18} />}
                  title="Convite para o app Luminix"
                  description="Card com as lojas e o acesso pelo navegador."
                  checked={!value.hidden.includes('app')}
                  onToggle={(visible) => toggleHidden('app', visible)}
                >
                  <SubToggle
                    label="Mostrar o código do espaço"
                    checked={!value.hidden.includes('code')}
                    onChange={(visible) => toggleHidden('code', visible)}
                  />
                </InfoCard>
              </section>
            ) : tab === 'servicos' ? (
              <section className="se-section" aria-labelledby="se-services">
                {value.style === 'links' ? null : (
                  <>
                    <h2 id="se-services">
                      Formato da seção
                      <HelpTip title="Qual formato escolher?">
                        “Lista” mostra a foto ao lado do texto. “Grade” coloca a foto em cima.
                        “Bento” dá destaque grande ao primeiro serviço. “Carrossel” arrasta para o
                        lado.
                      </HelpTip>
                    </h2>
                    <OptionCards
                      label="Formato da seção de serviços"
                      options={siteLayoutOptions.services}
                      value={look.services}
                      onChange={(services) => setLayout({ services })}
                      art={(id) => <ServicesArt id={id} />}
                      columns={2}
                    />
                  </>
                )}
                <h2>
                  Serviços em destaque ({value.featured.length}/6)
                  <HelpTip title="O que são os destaques?">
                    São os serviços que aparecem primeiro. Toque para escolher até 6; a ordem é a
                    dos números. Se escolher menos, completamos com outros do catálogo.
                  </HelpTip>
                </h2>
                <div className="se-pick">
                  {data.services.map((service) => {
                    const rank = value.featured.findIndex((item) => item.serviceId === service.id)
                    const assetId = value.servicePhotos.find(
                      (item) => item.serviceId === service.id,
                    )?.assetId
                    const url = assetId ? photos.get(assetId) : undefined
                    const full = rank < 0 && value.featured.length >= 6
                    return (
                      <button
                        key={service.id}
                        type="button"
                        className="se-pick-item"
                        aria-pressed={rank >= 0}
                        disabled={full}
                        title={full ? 'Tire um destaque para escolher outro' : undefined}
                        onClick={() =>
                          patch({
                            featured:
                              rank >= 0
                                ? value.featured.filter((item) => item.serviceId !== service.id)
                                : [...value.featured, { serviceId: service.id }],
                          })
                        }
                      >
                        <span className="se-pick-thumb">
                          {url ? (
                            <Image src={url} alt="" width={64} height={64} unoptimized />
                          ) : (
                            service.name.slice(0, 1)
                          )}
                        </span>
                        <span className="se-pick-name">
                          {service.name}
                          {service.category ? <small>{service.category}</small> : null}
                        </span>
                        <span className="se-pick-rank" aria-hidden>
                          {rank >= 0 ? rank + 1 : <Plus size={14} />}
                        </span>
                      </button>
                    )
                  })}
                </div>
                {value.featured.length > 1 ? (
                  <>
                    <p className="se-hero-label">Ordem dos destaques</p>
                    <ol className="se-featured">
                      {value.featured.map((item, index) => (
                        <li key={item.serviceId}>
                          <span className="se-rank">{index + 1}</span>
                          <span className="se-featured-name">{serviceName(item.serviceId)}</span>
                          <div className="se-link-actions is-row">
                            <button
                              type="button"
                              aria-label="Subir"
                              disabled={index === 0}
                              onClick={() => {
                                const next = [...value.featured]
                                ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
                                patch({ featured: next })
                              }}
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              type="button"
                              aria-label="Descer"
                              disabled={index === value.featured.length - 1}
                              onClick={() => {
                                const next = [...value.featured]
                                ;[next[index + 1], next[index]] = [next[index], next[index + 1]]
                                patch({ featured: next })
                              }}
                            >
                              <ArrowDown size={14} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </>
                ) : null}
                {value.style !== 'links' ? (
                  <>
                    <h2>
                      Seção de pacotes
                      <HelpTip title="De onde vêm os pacotes?">
                        São os pacotes e combos ativos que você cadastrou em Serviços → Pacotes.
                        Aqui você escolhe onde a seção aparece no site.
                      </HelpTip>
                    </h2>
                    <OptionCards
                      label="Seção de pacotes"
                      options={siteLayoutOptions.packages}
                      value={look.packages}
                      onChange={(packages) => setLayout({ packages })}
                    />
                  </>
                ) : null}
                <h2>
                  Fotos dos serviços
                  <HelpTip title="Preciso colocar foto em todos?">
                    Não. Sem foto, o serviço usa uma ilustração da categoria. As fotos também
                    aparecem na galeria e na área do cliente.
                  </HelpTip>
                </h2>
                <ul className="se-service-photos">
                  {data.services.map((service) => {
                    const assetId = value.servicePhotos.find(
                      (item) => item.serviceId === service.id,
                    )?.assetId
                    const url = assetId ? photos.get(assetId) : undefined
                    const sending = uploading?.target === service.id
                    return (
                      <li key={service.id} className={sending ? 'is-sending' : undefined}>
                        <span className="se-thumb">
                          {sending ? (
                            <Spinner size="sm" />
                          ) : url ? (
                            <Image src={url} alt="" width={52} height={52} unoptimized />
                          ) : (
                            <ImageIcon size={18} aria-hidden />
                          )}
                        </span>
                        <span className="se-service-name">
                          {service.name}
                          <small>
                            {sending
                              ? 'Enviando foto…'
                              : url
                                ? 'Com foto'
                                : 'Sem foto (ilustração)'}
                          </small>
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          isDisabled={busy !== ''}
                          onPress={() => {
                            photoTarget.current = service.id
                            serviceInput.current?.click()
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
                              onPress={() =>
                                patch({
                                  servicePhotos: value.servicePhotos.filter(
                                    (item) => item.serviceId !== service.id,
                                  ),
                                })
                              }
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
            ) : (
              <section className="se-section" aria-labelledby="se-gallery">
                <h2 id="se-gallery">
                  Galeria de fotos ({value.gallery.length}/24)
                  <HelpTip title="Que fotos colocar?">
                    Fotos do espaço, da equipe e de trabalhos prontos. A página mostra as 4
                    primeiras e um botão para ver todas. Envie só fotos que você pode publicar.
                  </HelpTip>
                </h2>
                <div className="se-gallery">
                  {value.gallery.map((id, index) => (
                    <figure key={id}>
                      {photos.get(id) ? (
                        <Image
                          src={photos.get(id)!}
                          alt={`Foto ${index + 1}`}
                          width={120}
                          height={120}
                          unoptimized
                        />
                      ) : null}
                      <Hint label="Tirar da galeria">
                        <Button
                          isIconOnly
                          size="sm"
                          className="se-gallery-remove"
                          aria-label={`Tirar foto ${index + 1} da galeria`}
                          onPress={() =>
                            patch({ gallery: value.gallery.filter((entry) => entry !== id) })
                          }
                        >
                          <Trash2 size={14} />
                        </Button>
                      </Hint>
                    </figure>
                  ))}
                  {uploading?.target === 'gallery'
                    ? Array.from({ length: uploading.count }, (_, index) => (
                        <figure key={`sending-${index}`} className="se-gallery-sending">
                          <Spinner size="sm" />
                          <small>Enviando…</small>
                        </figure>
                      ))
                    : null}
                  {value.gallery.length < 24 ? (
                    <button
                      type="button"
                      className="se-gallery-add"
                      disabled={busy !== ''}
                      onClick={() => galleryInput.current?.click()}
                    >
                      {busy === 'uploading' ? <Spinner size="sm" /> : <ImagePlus size={24} />}
                      Adicionar fotos
                    </button>
                  ) : null}
                </div>
                {value.servicePhotos.some(({ assetId }) => photos.has(assetId)) ? (
                  <>
                    <h2>
                      Também aparecem na galeria
                      <HelpTip title="De onde vêm essas fotos?">
                        São as fotos dos serviços (aba Serviços e editor da área do cliente). Para
                        tirar daqui, tire a foto do serviço.
                      </HelpTip>
                    </h2>
                    <div className="se-gallery is-linked">
                      {value.servicePhotos.flatMap(({ serviceId, assetId }) => {
                        const url = photos.get(assetId)
                        return url
                          ? [
                              <figure key={serviceId}>
                                <Image src={url} alt="" width={120} height={120} unoptimized />
                                <figcaption>{serviceName(serviceId)}</figcaption>
                              </figure>,
                            ]
                          : []
                      })}
                    </div>
                  </>
                ) : null}
                <p className="se-note">
                  Tirar uma foto da galeria remove do site; quem já salvou o link da imagem ainda
                  pode vê-la.
                </p>
              </section>
            )}
          </div>
        </aside>
        {!open ? (
          <Button className="se-reopen" onPress={() => setOpen(true)}>
            <PanelRightOpen size={18} aria-hidden /> Editar
          </Button>
        ) : null}
      </div>
      <input
        ref={linksBgInput}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void uploadLinksBg(file)
        }}
      />
      <input
        ref={avatarInput}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void uploadAvatar(file)
        }}
      />
      <input
        ref={galleryInput}
        hidden
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) void uploadFiles(files)
        }}
      />
      <input
        ref={serviceInput}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file && photoTarget.current) void uploadFiles([file], photoTarget.current)
        }}
      />
      {schedule.data ? (
        <ScheduleModal
          api={api}
          isOpen={schedule.open}
          onOpenChange={(open) => setSchedule((current) => ({ ...current, open }))}
          weekly={schedule.data.weeklyAvailability}
          professionals={schedule.data.professionals}
          professionalAvailability={schedule.data.professionalAvailability ?? []}
          canManageHours={schedule.data.canManageHours !== false}
          canManageVacations={schedule.data.canManageVacations === true}
          canManageTeam={schedule.data.canManageTeam !== false}
          initialTab="week"
          timezone={schedule.data.timezone}
          location={schedule.data.location}
          onSaved={(message) => void hoursSaved(message)}
        />
      ) : null}
    </div>
  )
}

/** A row of choice cards (radio group) with an optional tiny drawing per option. */
function OptionCards<T extends string>({
  label,
  options,
  value,
  onChange,
  art,
  columns = 3,
}: {
  label: string
  options: readonly { id: T; label: string; description?: string }[]
  value: T
  onChange: (value: T) => void
  art?: (id: T) => ReactNode
  columns?: 2 | 3 | 4
}) {
  return (
    <div className={`se-options is-${columns}`} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          className="se-option"
          onClick={() => onChange(option.id)}
        >
          {art ? <span className="se-option-art">{art(option.id)}</span> : null}
          <strong>{option.label}</strong>
          {option.description ? <small>{option.description}</small> : null}
          <span className="se-check" aria-hidden>
            <Check size={12} strokeWidth={3} />
          </span>
        </button>
      ))}
    </div>
  )
}

/** Accessible on/off switch used by the information cards. */
function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="se-switch"
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}

/** One block of the Informações tab: title, on/off switch and its fields when on. */
function InfoCard({
  icon,
  title,
  description,
  checked,
  onToggle,
  children,
}: {
  icon: ReactNode
  title: string
  description?: string
  checked?: boolean
  onToggle?: (checked: boolean) => void
  children?: ReactNode
}) {
  const open = checked !== false
  return (
    <section className={`se-card${open ? '' : ' is-off'}`}>
      <header>
        <span className="se-card-icon" aria-hidden>
          {icon}
        </span>
        <span className="se-card-title">
          <strong>{title}</strong>
          {description ? <small>{description}</small> : null}
        </span>
        {onToggle ? (
          <Switch checked={open} onChange={onToggle} label={`${title}: mostrar no site`} />
        ) : null}
      </header>
      {open && children ? <div className="se-card-body">{children}</div> : null}
    </section>
  )
}

/** Small row with a switch inside a card ("Mostrar minimapa"). */
function SubToggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="se-subtoggle">
      <span>{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  )
}

/** Wireframe of a services layout, drawn with spans (CSS in site-editor.css). */
function ServicesArt({ id }: { id: string }) {
  return (
    <span className={`se-wire is-${id}`} aria-hidden>
      <i />
      <i />
      <i />
      <i />
    </span>
  )
}
