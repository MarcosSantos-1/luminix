'use client'

import { Button } from '@heroui/react'
import {
  BadgePercent,
  CalendarCheck,
  CalendarHeart,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Eye,
  Image as ImageIcon,
  Info,
  Layers,
  PenLine,
  RectangleHorizontal,
  RectangleVertical,
  Smartphone,
  Sparkle,
  Square,
  Store,
  Type,
  Wand,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
  CheckboxField,
  DateInputField,
  MoneyField,
  SearchInput,
  SelectField,
  TextAreaField,
  TextInputField,
} from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { useWorkspaceSignals } from '../workspace/workspace-signals'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'
import {
  apiMessage,
  type AiInfo,
  type BeforeAfterPhoto,
  type FormatId,
} from './marketing-engine-model'
import { Lightbox } from './marketing-lightbox'
import { ServicePicker } from './marketing-service-picker'
import './marketing-engine.css'

export type AiKind = 'art' | 'text' | 'campaign' | 'beforeAfter' | 'banner' | 'free'

/** What a suggestion already knows when it opens the creation flow. */
export type AiPrefill = {
  objective?: string
  occasion?: string
  serviceId?: string
  promotionId?: string
  instructions?: string
  formats?: FormatId[]
  eventDate?: string
}

const kinds: { id: AiKind; label: string; hint: string; icon: typeof Wand }[] = [
  { id: 'art', label: 'Arte para postar', hint: 'Feed, story ou status', icon: ImageIcon },
  { id: 'text', label: 'Legenda e textos', hint: 'Post, WhatsApp e hashtags', icon: Type },
  { id: 'campaign', label: 'Campanha completa', hint: 'Várias peças juntas', icon: Layers },
  { id: 'beforeAfter', label: 'Antes e depois', hint: 'Com fotos da cliente', icon: Columns2 },
  {
    id: 'banner',
    label: 'Banner do app',
    hint: 'Aparece para as clientes',
    icon: RectangleHorizontal,
  },
  { id: 'free', label: 'Criar livre', hint: 'Só descreva o que quer', icon: PenLine },
]

const objectives: { id: string; label: string; icon: typeof Wand }[] = [
  { id: 'service', label: 'Um serviço', icon: Sparkle },
  { id: 'promotion', label: 'Promoção', icon: BadgePercent },
  { id: 'booking', label: 'Agenda aberta', icon: CalendarCheck },
  { id: 'seasonal', label: 'Data especial', icon: CalendarHeart },
  { id: 'institutional', label: 'O espaço', icon: Store },
]

const formatChoices: { id: FormatId; label: string; icon: typeof Wand }[] = [
  { id: 'portrait', label: 'Feed', icon: RectangleVertical },
  { id: 'story', label: 'Story', icon: Smartphone },
  { id: 'square', label: 'Quadrado', icon: Square },
  { id: 'banner', label: 'Banner', icon: RectangleHorizontal },
]

type Step = 'kind' | 'about' | 'before' | 'after' | 'details' | 'free' | 'done'

const stepTitle: Record<Step, string> = {
  kind: 'O que vamos criar?',
  about: 'Sobre o quê?',
  before: 'Foto de antes',
  after: 'Foto de depois',
  details: 'Últimos detalhes',
  free: 'Descreva a arte',
  done: 'Prontos para copiar',
}

function stepsOf(kind: AiKind | null): Step[] {
  if (!kind) return ['kind']
  if (kind === 'free') return ['kind', 'free']
  if (kind === 'beforeAfter') return ['kind', 'before', 'after', 'details']
  if (kind === 'text') return ['kind', 'about', 'details', 'done']
  return ['kind', 'about', 'details']
}

const cents = (value: string) => Number(value.replace(/\D/g, '')) || null

type Captions = { captions: string[]; whatsapp: string; hashtags: string[] }

/**
 * "Criar com IA" em etapas curtas, uma decisão por tela (bom no celular): o que criar, sobre o
 * quê e os últimos detalhes. "Criar livre" é só um texto. Estilo e cores vêm da Marca.
 */
export function MarketingAiStudio({
  api,
  kind: initialKind,
  prefill,
  today,
  onClose,
  onCreated,
}: {
  api: ClinicApi
  kind?: AiKind | null
  prefill?: AiPrefill
  today: string
  onClose: () => void
  onCreated: () => void
}) {
  const info = useClinicResource<AiInfo>(api, 'marketing/ai')
  const signals = useWorkspaceSignals()
  const start: AiKind | null =
    initialKind === 'art' && prefill?.formats?.length === 1 && prefill.formats[0] === 'banner'
      ? 'banner'
      : (initialKind ?? null)
  const [kind, setKind] = useState<AiKind | null>(start)
  const [step, setStep] = useState<Step>(start ? stepsOf(start)[1]! : 'kind')
  const [objective, setObjective] = useState(prefill?.objective ?? 'service')
  const [serviceId, setServiceId] = useState(prefill?.serviceId ?? '')
  const [promotionId, setPromotionId] = useState(prefill?.promotionId ?? '')
  const [occasion, setOccasion] = useState(prefill?.occasion ?? '')
  const [instructions, setInstructions] = useState(prefill?.instructions ?? '')
  const [price, setPrice] = useState('')
  const [validUntil, setValidUntil] = useState('')
  const [eventDate, setEventDate] = useState(prefill?.eventDate ?? '')
  const [single, setSingle] = useState<FormatId>(
    prefill?.formats?.[0] && prefill.formats[0] !== 'banner' ? prefill.formats[0] : 'portrait',
  )
  const [many, setMany] = useState<FormatId[]>(['portrait', 'story', 'banner'])
  const [photo, setPhoto] = useState('')
  const [before, setBefore] = useState('')
  const [after, setAfter] = useState('')
  // The client folder chosen for the "antes" stays open for the "depois".
  const [folder, setFolder] = useState<string | null>(null)
  const [showPrice, setShowPrice] = useState(false)
  const [showContact, setShowContact] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [texts, setTexts] = useState<Captions>()
  const [copied, setCopied] = useState<number>()
  // One key per intention: tapping twice never creates (or pays) twice.
  const [requestKey] = useState(() => crypto.randomUUID())

  const data = info.data
  const steps = stepsOf(kind)
  const position = steps.indexOf(step)
  const promotions = (data?.promotions ?? []).filter((item) => item.serviceIds.includes(serviceId))
  const formats: FormatId[] = kind === 'campaign' ? many : kind === 'banner' ? ['banner'] : [single]
  const left = data ? Math.max(0, data.usage.imageLimit - data.usage.images) : 0
  const makesImage = kind !== 'text'

  const aboutReady =
    objective === 'service'
      ? Boolean(serviceId)
      : objective === 'seasonal'
        ? Boolean(occasion.trim())
        : objective === 'promotion'
          ? Boolean(serviceId) && (Boolean(promotionId) || Boolean(cents(price)))
          : true
  const ready: Record<Step, boolean> = {
    kind: Boolean(kind),
    about: aboutReady,
    before: Boolean(before),
    after: Boolean(after),
    details: formats.length > 0 && (!makesImage || left >= formats.length),
    free: instructions.trim().length >= 6 && left >= 1,
    done: true,
  }
  const last = step === steps.at(-1) || (kind === 'text' && step === 'details')

  function choose(next: AiKind) {
    setKind(next)
    setError('')
    if (next === 'free') setObjective('free')
    else if (objective === 'free') setObjective('service')
    setStep(stepsOf(next)[1]!)
  }

  async function submit() {
    setBusy(true)
    setError('')
    const free = kind === 'free'
    const pair = kind === 'beforeAfter'
    const base = {
      objective: free ? 'free' : pair ? 'service' : objective,
      serviceId: free ? null : serviceId || null,
      instructions: instructions.trim(),
      occasion: !free && !pair && objective === 'seasonal' ? occasion.trim() : '',
    }
    try {
      if (kind === 'text') {
        setTexts(await api.post<Captions>('marketing/ai/captions', { ...base, showPrice }))
        setStep('done')
        return
      }
      const promo = !free && !pair && objective === 'promotion'
      await api.post('marketing/ai/campaigns', {
        ...base,
        ...(pair
          ? {
              instructions:
                base.instructions || 'Arte de antes e depois do tratamento com as fotos enviadas.',
              beforePhotoId: before,
              afterPhotoId: after,
            }
          : {}),
        requestKey,
        formats: free ? [single] : formats,
        family: 'auto',
        promotionId: promo ? promotionId || null : null,
        priceCents: promo && !promotionId ? cents(price) : null,
        validUntil: promo && !promotionId ? validUntil || null : null,
        eventDate: !free && !pair && objective === 'booking' ? eventDate || null : null,
        photoItemId: free || pair ? null : photo || null,
        showPrice: !free && showPrice,
        showContact: !free && showContact,
        showQr: false,
      })
      showToast(
        'Estamos criando sua arte. Ela aparece em Suas artes em cerca de um minuto.',
        'info',
      )
      signals?.refresh()
      onCreated()
    } catch (reason) {
      setError(apiMessage(reason instanceof ClinicApiError ? reason.message : ''))
    } finally {
      setBusy(false)
    }
  }

  const next = () => {
    if (last) return void submit()
    setStep(steps[position + 1]!)
  }
  const back = () => {
    setError('')
    if (step === 'done') return setStep('details')
    setStep(steps[position - 1]!)
  }
  const copy = (text: string, index: number) =>
    void navigator.clipboard?.writeText(text).then(() => setCopied(index))
  const chosen = kinds.find((item) => item.id === kind)

  return (
    <QuickModal
      isOpen
      size="lg"
      className="mk-modal mke-modal mka"
      onOpenChange={(open) => !open && onClose()}
      title={chosen && step !== 'kind' ? chosen.label : 'Criar com IA'}
      subtitle={
        <span className="mka-progress" aria-label={`Etapa ${position + 1} de ${steps.length}`}>
          {(kind ? steps : ['kind', 'about', 'details']).map((item, index) => (
            <i
              key={item}
              data-done={index < position || undefined}
              data-now={index === position || undefined}
            />
          ))}
          <span>{stepTitle[step]}</span>
        </span>
      }
      footer={
        <>
          {position > 0 ? (
            <Button variant="ghost" className="qm-foot-start" onPress={back}>
              <ChevronLeft size={17} aria-hidden /> Voltar
            </Button>
          ) : (
            <Button variant="secondary" onPress={onClose}>
              Cancelar
            </Button>
          )}
          {step === 'done' ? (
            <Button onPress={onClose}>
              <Check size={16} aria-hidden /> Concluir
            </Button>
          ) : step !== 'kind' ? (
            <Button isDisabled={busy || !data?.enabled || !ready[step]} onPress={next}>
              {last ? <Wand size={16} aria-hidden /> : null}
              {busy
                ? 'Enviando…'
                : last
                  ? kind === 'text'
                    ? 'Escrever textos'
                    : 'Criar arte'
                  : 'Continuar'}
              {last ? null : <ChevronRight size={17} aria-hidden />}
            </Button>
          ) : null}
        </>
      }
    >
      {data && !data.enabled ? (
        <p className="mk-notice">
          <Info size={16} aria-hidden />A criação com IA ainda não está ligada neste ambiente.
        </p>
      ) : null}
      {info.error ? <p className="mk-notice">{info.error}</p> : null}

      <div className="mka-step" key={step}>
        {step === 'kind' ? (
          <div className="mka-tiles">
            {kinds.map(({ id, label, hint, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={id === 'free' ? 'is-free' : undefined}
                aria-pressed={kind === id}
                onClick={() => choose(id)}
              >
                <span aria-hidden>
                  <Icon size={20} />
                </span>
                <strong>{label}</strong>
                <small>{hint}</small>
              </button>
            ))}
          </div>
        ) : null}

        {step === 'free' ? (
          <>
            <TextAreaField
              label="O que você quer na arte?"
              rows={5}
              maxLength={600}
              placeholder="Ex.: post chamando para limpeza de pele nesta sexta, clima de spa, tons claros."
              value={instructions}
              onChange={setInstructions}
            />
            <FormatPick value={[single]} onPick={setSingle} />
          </>
        ) : null}

        {step === 'about' ? (
          <>
            <div className="mka-options" role="radiogroup" aria-label="Sobre o quê">
              {objectives.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={objective === id}
                  onClick={() => setObjective(id)}
                >
                  <Icon size={17} aria-hidden />
                  {label}
                </button>
              ))}
            </div>
            {objective === 'service' || objective === 'promotion' ? (
              <ServicePicker
                label={objective === 'promotion' ? 'Serviço da promoção' : 'Qual serviço?'}
                services={data?.services ?? []}
                value={serviceId}
                onChange={(value) => {
                  setServiceId(value)
                  setPromotionId('')
                }}
              />
            ) : null}
            {objective === 'booking' ? (
              <>
                <ServicePicker
                  label="Qual serviço? (opcional)"
                  services={data?.services ?? []}
                  value={serviceId}
                  onChange={setServiceId}
                  none="Agenda em geral"
                />
                {makesImage ? (
                  <DateInputField
                    label="Qual dia? (opcional)"
                    value={eventDate}
                    onChange={setEventDate}
                    min={today}
                  />
                ) : null}
              </>
            ) : null}
            {objective === 'seasonal' ? (
              <TextInputField
                label="Qual data?"
                value={occasion}
                onChange={setOccasion}
                maxLength={80}
                placeholder="Ex.: Natal, Dia das Mães, Outubro Rosa"
              />
            ) : null}
            {objective === 'promotion' && serviceId ? (
              promotions.length ? (
                <SelectField
                  label="Promoção"
                  value={promotionId || 'none'}
                  onChange={(value) => setPromotionId(value === 'none' ? '' : value)}
                  options={[
                    ...promotions.map((item) => ({ id: item.id, label: item.name })),
                    { id: 'none', label: 'Outro valor' },
                  ]}
                />
              ) : null
            ) : null}
            {objective === 'promotion' && serviceId && !promotionId ? (
              <div className="mke-pair">
                <MoneyField label="Valor promocional" value={price} onChange={setPrice} />
                <DateInputField
                  label="Vale até (opcional)"
                  value={validUntil}
                  onChange={setValidUntil}
                  min={today}
                />
              </div>
            ) : null}
          </>
        ) : null}

        {step === 'before' || step === 'after' ? (
          data?.beforeAfterPhotos.length ? (
            <ClientPhotos
              key={step}
              folder={folder}
              onFolder={setFolder}
              label={step === 'before' ? 'Foto de antes' : 'Foto de depois'}
              photos={data.beforeAfterPhotos}
              value={step === 'before' ? before : after}
              taken={step === 'before' ? after : before}
              onChange={step === 'before' ? setBefore : setAfter}
            />
          ) : (
            <p className="mk-notice">
              <Info size={16} aria-hidden />
              Guarde as fotos em Mídia (pasta Antes e depois ou na pasta da cliente) para usar aqui.
            </p>
          )
        ) : null}

        {step === 'details' ? (
          <>
            {kind === 'beforeAfter' ? (
              <ServicePicker
                label="Qual tratamento? (opcional)"
                services={data?.services ?? []}
                value={serviceId}
                onChange={setServiceId}
                none="Não dizer"
              />
            ) : null}
            {kind === 'art' || kind === 'beforeAfter' ? (
              <FormatPick value={[single]} onPick={setSingle} hideBanner />
            ) : null}
            {kind === 'campaign' ? (
              <FormatPick
                multiple
                value={many}
                onPick={(id) =>
                  setMany((list) =>
                    list.includes(id) ? list.filter((item) => item !== id) : [...list, id],
                  )
                }
              />
            ) : null}
            <TextAreaField
              label="Quer dizer algo? (opcional)"
              rows={3}
              maxLength={600}
              placeholder="Escreva do seu jeito. Ex.: quero lotar a quinta à tarde."
              value={instructions}
              onChange={setInstructions}
            />
            {makesImage && kind !== 'beforeAfter' && data?.photos.length ? (
              <PhotoGrid
                label="Usar uma foto sua? (opcional)"
                photos={data.photos}
                value={photo}
                onChange={(id) => setPhoto(photo === id ? '' : id)}
                small
              />
            ) : null}
            <div className="mka-toggles">
              {kind !== 'beforeAfter' && serviceId && objective !== 'promotion' ? (
                <CheckboxField
                  label="Mostrar o preço"
                  isSelected={showPrice}
                  onChange={setShowPrice}
                />
              ) : null}
              {makesImage ? (
                <CheckboxField
                  label="Mostrar o contato"
                  isSelected={showContact}
                  onChange={setShowContact}
                />
              ) : null}
            </div>
          </>
        ) : null}

        {step === 'done' && texts ? (
          <ul className="mk-texts">
            {[
              ...texts.captions.map((text, index) => ({ label: `Legenda ${index + 1}`, text })),
              ...(texts.whatsapp ? [{ label: 'WhatsApp', text: texts.whatsapp }] : []),
              ...(texts.hashtags.length
                ? [{ label: 'Hashtags', text: texts.hashtags.join(' ') }]
                : []),
            ].map((item, index) => (
              <li key={item.label}>
                <header>
                  <strong>{item.label}</strong>
                  <Button size="sm" variant="secondary" onPress={() => copy(item.text, index)}>
                    {copied === index ? (
                      <Check size={14} aria-hidden />
                    ) : (
                      <Copy size={14} aria-hidden />
                    )}
                    {copied === index ? 'Copiado' : 'Copiar'}
                  </Button>
                </header>
                <p>{item.text}</p>
              </li>
            ))}
          </ul>
        ) : null}

        {error ? (
          <p className="mk-notice" role="alert">
            <Info size={16} aria-hidden />
            {error}
          </p>
        ) : null}
        {makesImage && data && (step === 'details' || step === 'free') ? (
          <small className="mk-muted mka-foot">
            A IA desenha a peça inteira com as cores da sua Marca. Restam {left} de{' '}
            {data.usage.imageLimit} criativos neste mês. Nada é publicado sem você aprovar.
          </small>
        ) : null}
      </div>
    </QuickModal>
  )
}

function FormatPick({
  value,
  onPick,
  multiple,
  hideBanner,
}: {
  value: FormatId[]
  onPick: (id: FormatId) => void
  multiple?: boolean
  hideBanner?: boolean
}): ReactNode {
  return (
    <div className="mk-form">
      <span className="mk-label">{multiple ? 'Formatos' : 'Formato'}</span>
      <div
        className="mka-options is-formats"
        role={multiple ? 'group' : 'radiogroup'}
        aria-label="Formato"
      >
        {formatChoices
          .filter((item) => !hideBanner || item.id !== 'banner')
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role={multiple ? undefined : 'radio'}
              aria-checked={multiple ? undefined : value.includes(id)}
              aria-pressed={multiple ? value.includes(id) : undefined}
              onClick={() => onPick(id)}
            >
              <Icon size={17} aria-hidden />
              {label}
            </button>
          ))}
      </div>
    </div>
  )
}

const folderOf = (photo: BeforeAfterPhoto) =>
  photo.clientId ?? (photo.folder === 'before_after' ? 'before_after' : 'other')

/**
 * Before and after start by the client: one folder per client (plus the loose photos), then her
 * photos, each of which can be seen large before being chosen.
 */
function ClientPhotos({
  label,
  photos,
  value,
  taken,
  folder,
  onFolder,
  onChange,
}: {
  label: string
  photos: BeforeAfterPhoto[]
  value: string
  taken?: string
  folder: string | null
  onFolder: (id: string | null) => void
  onChange: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [viewing, setViewing] = useState<number | null>(null)
  const folders = new Map<string, { name: string; photos: BeforeAfterPhoto[] }>()
  for (const photo of photos) {
    const id = folderOf(photo)
    const entry = folders.get(id) ?? {
      name:
        photo.clientName ??
        (id === 'before_after' ? 'Pasta Antes e depois' : 'Outras fotos da galeria'),
      photos: [],
    }
    entry.photos.push(photo)
    folders.set(id, entry)
  }
  const open = folder ? folders.get(folder) : undefined
  const needle = query.trim().toLocaleLowerCase('pt-BR')
  const listed = [...folders.entries()]
    .filter(([, entry]) => !needle || entry.name.toLocaleLowerCase('pt-BR').includes(needle))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'pt-BR'))

  if (!open)
    return (
      <div className="mk-form">
        <span className="mk-label">{label}: de qual cliente?</span>
        <SearchInput
          ariaLabel="Buscar cliente"
          placeholder="Buscar cliente"
          value={query}
          onChange={setQuery}
        />
        <ul className="mk-folders">
          {listed.map(([id, entry]) => (
            <li key={id}>
              <button type="button" onClick={() => onFolder(id)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={entry.photos[0]!.url} alt="" loading="lazy" />
                <strong>{entry.name}</strong>
                <small>
                  {entry.photos.length} {entry.photos.length === 1 ? 'foto' : 'fotos'}
                </small>
              </button>
            </li>
          ))}
        </ul>
        {!listed.length ? <p className="mk-muted">Nenhuma cliente com esse nome.</p> : null}
      </div>
    )
  return (
    <div className="mk-form">
      <div className="mk-row">
        <Button size="sm" variant="secondary" onPress={() => onFolder(null)}>
          <ChevronLeft size={15} aria-hidden /> Outra cliente
        </Button>
        <strong>{open.name}</strong>
      </div>
      <span className="mk-label">{label}</span>
      <div className="mk-pick" role="radiogroup" aria-label={label}>
        {open.photos.map((item, index) => (
          <div key={item.id}>
            <button
              type="button"
              role="radio"
              aria-checked={value === item.id}
              aria-label={item.title || `Foto ${index + 1}`}
              disabled={taken === item.id}
              onClick={() => onChange(item.id)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.url} alt="" loading="lazy" />
              {value === item.id ? <Check size={18} className="mka-photo-on" aria-hidden /> : null}
              {taken === item.id ? <em>Já é o antes</em> : null}
            </button>
            <Button size="sm" variant="secondary" onPress={() => setViewing(index)}>
              <Eye size={14} aria-hidden /> Ver foto
            </Button>
          </div>
        ))}
      </div>
      {viewing !== null ? (
        <Lightbox
          start={viewing}
          items={open.photos.map((item) => ({ url: item.url, label: item.title || open.name }))}
          onClose={() => setViewing(null)}
        />
      ) : null}
    </div>
  )
}

/** Picks one photo of the library (the other side of a before/after is shown taken). */
function PhotoGrid({
  label,
  photos,
  value,
  taken,
  onChange,
  small,
}: {
  label: string
  photos: { id: string; title: string; url: string }[]
  value: string
  taken?: string
  onChange: (id: string) => void
  small?: boolean
}) {
  return (
    <div className="mk-form">
      <span className="mk-label">{label}</span>
      <div className={small ? 'mke-photos' : 'mka-photos'} role="radiogroup" aria-label={label}>
        {photos.slice(0, 40).map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={value === item.id}
            aria-label={item.title || 'Foto'}
            disabled={taken === item.id}
            onClick={() => onChange(item.id)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.url} alt="" loading="lazy" />
            {value === item.id ? <Check size={18} className="mka-photo-on" aria-hidden /> : null}
          </button>
        ))}
      </div>
    </div>
  )
}
