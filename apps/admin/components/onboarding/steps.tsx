import { CommissionField } from '@/components/ui/commission-field'
import { DepositSettings } from './deposit-settings'
import { ConnectPanel, type ConnectPhase } from '@/components/payments/connect-panel'
import { ThemePicker } from '@/components/space-theme'
import { spaceTheme } from '@/lib/space-theme'
import {
  Accordion,
  Button,
  Card,
  Checkbox,
  Label,
  Link as TextLink,
  ScrollShadow,
  Separator,
  toast,
} from '@heroui/react'
import {
  AtSign,
  Banknote,
  Briefcase,
  Building2,
  Calendar,
  Check,
  ClipboardCheck,
  Clock3,
  CreditCard,
  Globe,
  Hash,
  House,
  IdCard,
  ImagePlus,
  Info,
  ListChecks,
  Loader2,
  Mail,
  MapPin,
  Mars,
  MoreHorizontal,
  Plus,
  Pencil,
  Phone,
  Scissors,
  Search,
  Star,
  Store,
  Shield,
  Trash2,
  Upload,
  UserPlus,
  UserRound,
  Users,
  Venus,
  X,
} from 'lucide-react'
import Image from 'next/image'
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from 'react'
import { SpecialTreatments } from './special-treatments'
import { LogoStudio, type LogoStudioMode } from './logo-studio'
import { ServiceImport } from './service-import'
import { clinicCategoryOptions, type ClinicCategory } from '@/lib/clinic-category'
import { formatBrPhone, toE164Phone } from '@/lib/phone'
import { foundedYearProblem } from '@/lib/founded-year'
import { useStaff } from '@/components/staff-provider'
import { useClinic } from '@/components/clinic-workspace'
import { uploadClinicMedia } from '@/lib/media-upload'
import { AddressMap } from './address-map'
import {
  isSpaceKind,
  spaceDisplayName,
  spaceKindLabel,
  spaceKinds,
  useSpaceCopy,
} from '@/lib/space-kind'
import {
  applyClinicAudience,
  catalogItemIsSensitive,
  categories,
  serviceIsIntimate,
  categoryArtSrc,
  durationChoices,
  effectiveServiceAudience,
  formatDuration,
  formatMoney,
  formatMoneyAmount,
  parseMoneyInput,
  intimateAudiencesFor,
  isAudience,
  professionalAvatarSrc,
  serviceFromCatalog,
  syncIntimateServiceAudiences,
  servicesInCategory,
  evaluationItem,
  type Audience,
  type Payload,
  type Professional,
  type Service,
} from './model'
import {
  BlurDialog,
  BlurDrawer,
  ChoiceCard,
  GlassField,
  GlassSelect,
  QuietButton,
  RequiredMark,
  SectionIssue,
  StepEnd,
  useOverlayState,
  type FieldErrors,
} from './ui'

const priceOptions = [
  { id: 'fixed', label: 'Preço fixo' },
  { id: 'quote', label: 'Sob consulta' },
]

const audienceChoices = [
  { id: 'all', label: 'Todos', icon: Users, tone: 'all' },
  { id: 'women', label: 'Feminino', icon: Venus, tone: 'women' },
  { id: 'men', label: 'Masculino', icon: Mars, tone: 'men' },
] as const

function audienceLabel(value: Audience) {
  return audienceChoices.find((option) => option.id === value)?.label ?? 'Todos'
}

function IntimateAudienceCards({
  services,
  audienceFor,
  onChange,
  question,
  labels = 'short',
  required = false,
  errorFor,
}: {
  services: Service[]
  audienceFor: (service: Service) => Audience | undefined
  onChange: (service: Service, audience: Audience) => void
  question: string
  labels?: 'full' | 'short' | 'named'
  required?: boolean
  errorFor?: (service: Service) => string | undefined
}) {
  if (services.length === 0) return null
  return (
    <div className="ob2-intimate-list">
      {services.map((service) => {
        const value = audienceFor(service)
        const error = errorFor?.(service)
        return (
          <div data-field={`audience-${service.id}`} key={service.id}>
            <Card className={`ob2-panel ob2-intimate-card${value ? '' : ' is-pending'}`}>
              <Card.Content className="ob2-intimate-body">
                <div className="ob2-intimate-head">
                  <span className="ob2-intimate-icon" aria-hidden>
                    <Shield size={18} />
                  </span>
                  <div>
                    <strong>{service.name}</strong>
                    <p>
                      {question}
                      {required ? <RequiredMark /> : null}
                    </p>
                    {error ? (
                      <p className="ob2-field-error" role="alert">
                        {error}
                      </p>
                    ) : null}
                  </div>
                </div>
                <AudienceChoices
                  layout="inline"
                  labels={labels}
                  marked
                  value={value}
                  onChange={(audience) => onChange(service, audience)}
                />
              </Card.Content>
            </Card>
          </div>
        )
      })}
    </div>
  )
}

function clinicServesSingleGender(audience: Audience | undefined) {
  return audience === 'women' || audience === 'men'
}

function AudienceChoices({
  value,
  onChange,
  layout = 'stack',
  labels = 'full',
  marked = false,
}: {
  value?: Audience
  onChange: (value: Audience) => void
  layout?: 'stack' | 'inline' | 'compact'
  labels?: 'full' | 'short' | 'named'
  marked?: boolean
}) {
  const compact = labels === 'short' || labels === 'named'
  const layoutClass = [
    layout === 'compact'
      ? 'ob2-audience is-inline is-compact'
      : layout === 'inline'
        ? 'ob2-audience is-inline'
        : 'ob2-audience',
    compact ? 'is-short' : '',
    labels === 'named' ? 'is-named' : '',
    marked ? 'is-marked' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={layoutClass}>
      {audienceChoices.map((option) => {
        const Icon = option.icon
        const shortLabel = option.id === 'women' ? 'F' : option.id === 'men' ? 'M' : 'Todos'
        const showIcon = labels !== 'short' || option.id !== 'all'
        return (
          <Checkbox
            key={option.id}
            className={`ob2-audience-option is-${option.tone}${value === option.id ? ' is-selected' : ''}`}
            isSelected={value != null && value === option.id}
            onChange={() => onChange(option.id)}
          >
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              {showIcon ? (
                <span className="ob2-audience-icon" aria-hidden>
                  <Icon size={18} />
                </span>
              ) : null}
              <Label>{labels === 'short' ? shortLabel : option.label}</Label>
            </Checkbox.Content>
          </Checkbox>
        )
      })}
    </div>
  )
}

function maskTaxId(kind: 'cpf' | 'cnpj', value: string) {
  const digits = value.replace(/\D/g, '').slice(0, kind === 'cpf' ? 11 : 14)
  if (kind === 'cpf') {
    return digits
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
  }
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2')
}

function groupIndexedServices<T extends { item: Service; position: number }>(input: T[]) {
  // The first-visit evaluation opens its area.
  const entries = [...input].sort(
    (a, b) => Number(Boolean(b.item.evaluation)) - Number(Boolean(a.item.evaluation)),
  )
  const grouped = new Map<string, T[]>()
  for (const entry of entries) {
    const list = grouped.get(entry.item.category) ?? []
    list.push(entry)
    grouped.set(entry.item.category, list)
  }
  // The evaluation opens the list, ahead of the areas.
  const order: string[] = [evaluationItem.categoria, ...categories].filter((name) =>
    grouped.has(name),
  )
  for (const name of grouped.keys()) {
    if (!order.includes(name)) order.push(name)
  }
  return order.map((category) => ({ category, entries: grouped.get(category)! }))
}

function groupServicesByCategory(services: Service[]) {
  const grouped = new Map<string, Service[]>()
  for (const service of services) {
    const list = grouped.get(service.category) ?? []
    list.push(service)
    grouped.set(service.category, list)
  }
  const order: string[] = [...categories.filter((name) => grouped.has(name))]
  for (const name of grouped.keys()) {
    if (!order.includes(name)) order.push(name)
  }
  return order.map((category) => ({ category, services: grouped.get(category)! }))
}

function selectedByCategory(services: Payload['services']) {
  const grouped = new Map<string, string[]>()
  for (const service of services) {
    const names = grouped.get(service.category) ?? []
    names.push(service.name)
    grouped.set(service.category, names)
  }
  const known = categories.filter((category) => grouped.has(category))
  const extra = [...grouped.keys()].filter(
    (category) => !(categories as readonly string[]).includes(category),
  )
  return [...known, ...extra].map((category) => ({
    category,
    names: grouped.get(category) ?? [],
  }))
}

function priceLabel(service: Service) {
  if (service.priceType === 'quote') return 'Sob consulta'
  return formatMoney(service.priceCents)
}

export function ClinicStep({
  payload,
  setPayload,
  error,
  fieldErrors = {},
  footer,
  onUploadingChange,
  preview = false,
  logoMode,
  onLogoModeChange,
  onSkipLogo = () => {},
}: {
  payload: Payload
  setPayload: (value: Payload) => void
  error: string
  fieldErrors?: FieldErrors
  footer: ReactNode
  onUploadingChange?: (busy: boolean) => void
  preview?: boolean
  /** The page controls these to remind about a missing logo; alone, the step keeps its own. */
  logoMode?: LogoStudioMode
  onLogoModeChange?: (mode: LogoStudioMode) => void
  onSkipLogo?: () => void
}) {
  const details = useOverlayState()
  const [ownLogoMode, setOwnLogoMode] = useState<LogoStudioMode>(null)
  const copy = useSpaceCopy()
  const change = (key: keyof Payload['clinic'], value: string) =>
    setPayload({ ...payload, clinic: { ...payload.clinic, [key]: value } })
  const setHomeService = (homeService: boolean) => {
    const clearDay = (day: Payload['businessHours'][number]) =>
      homeService ? day : { ...day, homeVisit: false }
    setPayload({
      ...payload,
      clinic: { ...payload.clinic, homeService },
      businessHours: payload.businessHours.map(clearDay),
      professionalSchedules: payload.professionalSchedules.map((person) => ({
        ...person,
        days: person.days.map(clearDay),
      })),
    })
  }
  const changePhone = (value: string) => {
    const normalized = toE164Phone(value)
    setPayload({ ...payload, phone: normalized || formatBrPhone(value) })
  }
  const kind = payload.clinic.taxIdKind === 'cpf' ? 'cpf' : 'cnpj'
  return (
    <>
      <Card className="ob2-panel">
        <Card.Content className="ob2-form ob2-clinic-form">
          <section className="space-theme-section">
            <h2>{copy('Tema do espaço')}</h2>
            <p>Escolha as cores que combinam com você. Depois, você pode mudar em Configurações.</p>
            <ThemePicker
              value={spaceTheme(payload.clinic.theme)}
              onChange={(theme) => setPayload({ ...payload, clinic: { ...payload.clinic, theme } })}
            />
          </section>
          <div className="ob2-clinic-layout">
            <div className="ob2-clinic-fields">
              <div className="ob2-space-name">
                <GlassSelect
                  label="Tipo"
                  icon={<Store size={18} />}
                  value={payload.clinic.spaceKind ?? ''}
                  placeholder="Escolha"
                  required
                  field="spaceKind"
                  error={fieldErrors.spaceKind}
                  options={spaceKinds.map(({ id, label }) => ({ id, label }))}
                  onChange={(value) =>
                    isSpaceKind(value) &&
                    setPayload({ ...payload, clinic: { ...payload.clinic, spaceKind: value } })
                  }
                />
                <GlassField
                  label={
                    payload.clinic.spaceKind
                      ? `Nome ${payload.clinic.spaceKind === 'clinica' ? 'da' : 'do'} ${spaceKindLabel(payload.clinic.spaceKind)}`
                      : 'Nome do espaço'
                  }
                  icon={<Building2 size={18} />}
                  value={payload.name}
                  placeholder="Ex.: Luniere"
                  required
                  field="name"
                  error={fieldErrors.name}
                  onChange={(value) => setPayload({ ...payload, name: value })}
                />
              </div>
              <GlassSelect
                label="Categoria"
                icon={<Scissors size={18} />}
                value={payload.clinic.category ?? ''}
                placeholder="Como aparece para as clientes"
                field="category"
                options={clinicCategoryOptions.map(({ id, label }) => ({ id, label }))}
                onChange={(value) =>
                  setPayload({
                    ...payload,
                    clinic: { ...payload.clinic, category: value as ClinicCategory },
                  })
                }
              />
              {payload.clinic.spaceKind && payload.name.trim() ? (
                <p className="ob2-space-preview">
                  Suas clientes vão ver{' '}
                  <strong>{spaceDisplayName(payload.clinic.spaceKind, payload.name)}</strong> na
                  agenda, no site e nos lembretes.
                </p>
              ) : null}
              <GlassField
                label="Ano de abertura"
                icon={<Calendar size={18} />}
                inputMode="numeric"
                maxLength={4}
                value={payload.clinic.foundedYear}
                placeholder="AAAA"
                field="foundedYear"
                error={
                  // Warns as soon as the four digits are in; shorter ones only on "continue".
                  payload.clinic.foundedYear.length === 4
                    ? foundedYearProblem(payload.clinic.foundedYear) || undefined
                    : fieldErrors.foundedYear
                }
                onChange={(value) => change('foundedYear', value.replace(/\D/g, ''))}
              />
              <div className="ob2-tax-kind">
                <Button
                  className={kind === 'cnpj' ? 'is-selected' : ''}
                  variant="ghost"
                  aria-pressed={kind === 'cnpj'}
                  onPress={() =>
                    setPayload({
                      ...payload,
                      clinic: {
                        ...payload.clinic,
                        taxIdKind: 'cnpj',
                        taxId: maskTaxId('cnpj', payload.clinic.taxId),
                      },
                    })
                  }
                >
                  CNPJ
                  <span className="ob2-choice-mark is-single" aria-hidden />
                </Button>
                <Button
                  className={kind === 'cpf' ? 'is-selected' : ''}
                  variant="ghost"
                  aria-pressed={kind === 'cpf'}
                  onPress={() =>
                    setPayload({
                      ...payload,
                      clinic: {
                        ...payload.clinic,
                        taxIdKind: 'cpf',
                        taxId: maskTaxId('cpf', payload.clinic.taxId),
                      },
                    })
                  }
                >
                  CPF
                  <span className="ob2-choice-mark is-single" aria-hidden />
                </Button>
              </div>
              <GlassField
                label={kind === 'cnpj' ? 'CNPJ' : 'CPF do responsável'}
                icon={<IdCard size={18} />}
                inputMode="numeric"
                value={payload.clinic.taxId}
                placeholder={kind === 'cnpj' ? '00.000.000/0000-00' : '000.000.000-00'}
                required
                field="taxId"
                error={fieldErrors.taxId}
                onChange={(value) => change('taxId', maskTaxId(kind, value))}
              />
            </div>
            <ClinicLogoDropzone
              payload={payload}
              setPayload={setPayload}
              onBusyChange={onUploadingChange}
              previewOnly={preview}
              mode={logoMode === undefined ? ownLogoMode : logoMode}
              onModeChange={onLogoModeChange ?? setOwnLogoMode}
              onSkip={onSkipLogo}
            />
          </div>
          <div className="ob2-clinic-audience">
            <p className="ob2-dialog-section">Público padrão</p>
            <AudienceChoices
              layout="inline"
              value={payload.clinic.defaultAudience || 'all'}
              onChange={(audience) => setPayload(applyClinicAudience(payload, audience))}
            />
          </div>
          <div className="ob2-clinic-home">
            <p className="ob2-dialog-section">Atende na casa da cliente?</p>
            <p className="ob2-copy">
              {copy(
                'O padrão é não. Marque sim só se alguém da clínica vai até o endereço da cliente.',
              )}{' '}
              Aí, <span className="ob2-phrase">em cada dia dos horários</span>, dá para ligar o
              atendimento em domicílio.
            </p>
            <div className="ob2-clinic-home-choices">
              <Checkbox
                className="ob2-audience-option is-all"
                isSelected={payload.clinic.homeService !== true}
                onChange={() => setHomeService(false)}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label>Não</Label>
                </Checkbox.Content>
              </Checkbox>
              <Checkbox
                className="ob2-audience-option is-women"
                isSelected={payload.clinic.homeService === true}
                onChange={() => setHomeService(true)}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="ob2-audience-icon" aria-hidden>
                    <House size={18} />
                  </span>
                  <Label>Sim, atende em domicílio</Label>
                </Checkbox.Content>
              </Checkbox>
            </div>
          </div>
          <div className="ob2-contact-fields">
            <div className="ob2-contact-heading">
              <p className="ob2-dialog-section">Contato da pessoa responsável</p>
              <small>
                Trouxemos estes dados da conta. Eles podem ser corrigidos aqui sem alterar a senha.
              </small>
            </div>
            <div className="ob2-contact-grid">
              <GlassField
                label="Nome"
                icon={<UserRound size={18} />}
                value={payload.ownerName}
                placeholder="Pessoa responsável"
                autoComplete="name"
                required
                field="ownerName"
                error={fieldErrors.ownerName}
                onChange={(value) => setPayload({ ...payload, ownerName: value })}
              />
              <GlassField
                label="E-mail de contato"
                icon={<Mail size={18} />}
                type="email"
                inputMode="email"
                value={payload.email}
                placeholder="contato@clinica.com"
                autoComplete="email"
                required
                field="email"
                error={fieldErrors.email}
                onChange={(value) => setPayload({ ...payload, email: value })}
              />
              <GlassField
                label="Celular"
                icon={<Phone size={18} />}
                type="tel"
                inputMode="tel"
                value={formatBrPhone(payload.phone) || payload.phone}
                placeholder="(11) 99999-9999"
                autoComplete="tel"
                required
                field="phone"
                error={fieldErrors.phone}
                onChange={changePhone}
              />
            </div>
          </div>
          <div className="ob2-clinic-more">
            <QuietButton onPress={details.open}>
              <MoreHorizontal size={16} /> {copy('Mais detalhes da clínica')}
            </QuietButton>
          </div>
          <div className="ob2-clinic-continue">
            <StepEnd error={error} footer={footer} />
          </div>
        </Card.Content>
      </Card>
      <BlurDrawer state={details} title="Mais detalhes">
        <p className="ob2-copy">
          {copy(
            'Nada disto é obrigatório para abrir a clínica. Você completa quando quiser, no painel.',
          )}
        </p>
        <GlassField
          label="Instagram"
          icon={<AtSign size={18} />}
          value={payload.clinic.instagram}
          placeholder="@clinica"
          onChange={(value) => change('instagram', value)}
        />
        <GlassField
          label="Site ou página"
          icon={<Globe size={18} />}
          value={payload.clinic.website}
          placeholder="https://"
          onChange={(value) => change('website', value)}
        />
        <GlassField
          label="Facebook"
          icon={<Hash size={18} />}
          value={payload.clinic.facebook}
          placeholder="facebook.com/clinica"
          onChange={(value) => change('facebook', value)}
        />
      </BlurDrawer>
    </>
  )
}

function ImageDropzone({
  label,
  emptyHint,
  fileHint,
  preview,
  fileName,
  onPreviewChange,
  onFile,
  previewOnly = false,
  className = 'ob2-logo-drop',
}: {
  label: string
  emptyHint: string
  fileHint: string
  preview: string | null
  fileName: string
  onPreviewChange: (preview: string | null, fileName: string) => void
  onFile: (file: File) => Promise<void>
  previewOnly?: boolean
  className?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)

  async function acceptFile(file: File | undefined) {
    if (!file || busy) return
    if (!previewOnly) onPreviewChange(URL.createObjectURL(file), file.name)
    setBusy(true)
    try {
      await onFile(file)
    } catch (error) {
      toast.danger(error instanceof Error ? error.message : 'Não foi possível enviar a imagem.')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    void acceptFile(event.dataTransfer.files?.[0])
  }

  return (
    <div
      className={`${className}${dragging ? ' is-dragging' : ''}${preview ? ' has-preview' : ''}${busy ? ' is-uploading' : ''}`}
      onDragEnter={(event) => {
        event.preventDefault()
        if (busy) return
        dragDepth.current += 1
        setDragging(true)
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        event.preventDefault()
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDragging(false)
      }}
      onDrop={onDrop}
      role="button"
      tabIndex={busy ? -1 : 0}
      aria-busy={busy}
      aria-disabled={busy}
      onClick={() => {
        if (!busy) inputRef.current?.click()
      }}
      onKeyDown={(event) => {
        if (busy) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          inputRef.current?.click()
        }
      }}
      aria-label={label}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        disabled={busy}
        onChange={(event) => void acceptFile(event.target.files?.[0])}
      />
      <span className="ob2-logo-frame">
        {preview ? (
          <Image
            src={preview}
            alt=""
            className="ob2-logo-preview"
            width={512}
            height={512}
            unoptimized
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <span className="ob2-logo-drop-icon" aria-hidden>
            <ImagePlus size={26} />
          </span>
        )}
        {dragging ? (
          <span className="ob2-logo-drop-hint" aria-hidden>
            <Upload size={16} />
            Solte para enviar
          </span>
        ) : null}
        {busy ? (
          <span className="ob2-upload-veil" role="status" aria-label="Enviando imagem">
            <Loader2 className="ob2-upload-spinner" size={22} />
          </span>
        ) : null}
      </span>
      <div className="ob2-logo-drop-meta">
        <strong>{preview ? fileName || label : label}</strong>
        <span>
          {busy ? (
            'Enviando…'
          ) : preview ? (
            fileHint
          ) : (
            <>
              Arraste ou <em>escolha o arquivo</em>
            </>
          )}
        </span>
        {!preview ? <small>{emptyHint}</small> : null}
      </div>
    </div>
  )
}

function ProfessionalPhotoField({
  gender,
  preview,
  onPreviewChange,
  onFile,
  previewOnly = false,
}: {
  gender: Professional['gender']
  preview: string | null
  onPreviewChange: (preview: string | null) => void
  onFile: (file: File) => Promise<void>
  previewOnly?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)

  async function acceptFile(file: File | undefined) {
    if (!file || busy) return
    if (!previewOnly) onPreviewChange(URL.createObjectURL(file))
    setBusy(true)
    try {
      await onFile(file)
    } catch (error) {
      toast.danger(error instanceof Error ? error.message : 'Não foi possível enviar a foto.')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const photoTitle = gender === 'male' ? 'Foto do profissional' : 'Foto da profissional'

  return (
    <div
      className={`ob2-pro-photo-hero${dragging ? ' is-dragging' : ''}${preview ? ' has-upload' : ''}${busy ? ' is-uploading' : ''}`}
      aria-busy={busy}
      onDragEnter={(event) => {
        event.preventDefault()
        if (!busy) setDragging(true)
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        event.preventDefault()
        setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        void acceptFile(event.dataTransfer.files?.[0])
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        disabled={busy}
        onChange={(event) => void acceptFile(event.target.files?.[0])}
      />
      <button
        type="button"
        className="ob2-pro-photo-ring"
        aria-label={preview ? 'Trocar foto' : 'Escolher foto'}
        disabled={busy}
        onClick={() => {
          if (!busy) inputRef.current?.click()
        }}
      >
        <span className="ob2-pro-photo-preview" aria-hidden>
          {preview ? (
            <Image
              src={preview}
              alt=""
              className="ob2-pro-photo-image"
              width={512}
              height={512}
              unoptimized
            />
          ) : (
            <Image
              className="ob2-pro-photo-image"
              src={professionalAvatarSrc[gender]}
              alt=""
              width={512}
              height={512}
            />
          )}
          {busy ? (
            <span className="ob2-pro-photo-veil">
              <Loader2 className="ob2-upload-spinner" size={28} />
            </span>
          ) : null}
        </span>
        <span className="ob2-pro-photo-badge" aria-hidden>
          <ImagePlus size={18} />
        </span>
      </button>
      <div className="ob2-pro-photo-copy">
        <strong>{photoTitle}</strong>
        <span aria-live="polite">
          {busy ? 'Otimizando e enviando…' : 'Opcional · PNG, JPG ou WebP.'}
        </span>
        <div className="ob2-pro-photo-actions">
          <Button
            className="ob2-pro-photo-btn"
            variant="secondary"
            isDisabled={busy}
            onPress={() => inputRef.current?.click()}
          >
            Escolher arquivo
          </Button>
          {preview ? (
            <Button
              className="ob2-pro-photo-clear"
              variant="ghost"
              isDisabled={busy}
              onPress={() => onPreviewChange(null)}
            >
              Usar avatar padrão
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function localImagePreview(file: File): Promise<string> {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    return Promise.reject(new Error('Escolha uma imagem PNG, JPG ou WebP de até 10 MB.'))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Não foi possível abrir a imagem.'))
    reader.readAsDataURL(file)
  })
}

function ClinicLogoDropzone({
  payload,
  setPayload,
  onBusyChange,
  previewOnly,
  mode,
  onModeChange,
  onSkip,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
  onBusyChange?: (busy: boolean) => void
  previewOnly: boolean
  mode: LogoStudioMode
  onModeChange: (mode: LogoStudioMode) => void
  onSkip: () => void
}) {
  const { clinic } = useClinic()
  const staff = useStaff()
  const [preview, setPreview] = useState<string | null>(null)
  const [fileName, setFileName] = useState('')
  const payloadRef = useRef(payload)
  useEffect(() => {
    payloadRef.current = payload
  }, [payload])

  async function upload(file: File) {
    onBusyChange?.(true)
    try {
      if (previewOnly) {
        const logoUrl = await localImagePreview(file)
        setFileName(file.name)
        const current = payloadRef.current
        setPayload({
          ...current,
          clinic: { ...current.clinic, logoAssetId: undefined, logoUrl },
        })
        return
      }
      if (!staff.user) throw new Error('Sua sessão expirou. Entre novamente.')
      const result = await uploadClinicMedia({
        clinicId: clinic.id,
        token: await staff.user.getIdToken(),
        kind: 'clinic_logo',
        file,
      })
      setPreview(result.asset.largeUrl)
      const current = payloadRef.current
      setPayload({
        ...current,
        clinic: {
          ...current.clinic,
          logoAssetId: result.asset.id,
          logoUrl: result.asset.largeUrl,
        },
      })
    } finally {
      onBusyChange?.(false)
    }
  }

  return (
    <div className="ob2-logo-column">
      <ImageDropzone
        label="Logo da clínica"
        emptyHint="PNG, JPG ou WebP"
        fileHint={
          previewOnly
            ? 'Clique ou arraste para trocar a prévia'
            : 'Imagem salva · clique ou arraste para trocar'
        }
        previewOnly={previewOnly}
        preview={preview ?? payload.clinic.logoUrl ?? null}
        fileName={fileName}
        onPreviewChange={(next, name) => {
          setPreview((current) => {
            if (current && current !== next) URL.revokeObjectURL(current)
            return next
          })
          setFileName(name)
        }}
        onFile={upload}
      />
      <LogoStudio
        mode={mode}
        onModeChange={onModeChange}
        theme={payload.clinic.theme}
        onSkip={onSkip}
        onUse={async (file) => {
          // The new logo replaces whatever the dropzone was showing.
          await upload(file)
          if (previewOnly) setPreview(null)
        }}
      />
    </div>
  )
}

/**
 * The space's first-visit evaluation. It is not a regular treatment: it stays off the panel's
 * service list and is how someone new books from the site.
 */
function EvaluationCard({
  payload,
  setPayload,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
}) {
  const selected = payload.services.some((service) => service.name === evaluationItem.nome)
  function toggle() {
    // Replaces any per-area evaluation left in an older draft.
    const removed = new Set(
      payload.services.filter((service) => service.evaluation).map((service) => service.id),
    )
    const services = payload.services.filter((service) => !removed.has(service.id))
    setPayload({
      ...payload,
      services: selected
        ? services
        : [serviceFromCatalog(evaluationItem, payload.clinic.defaultAudience), ...services],
      professionals: payload.professionals.map((person) => ({
        ...person,
        serviceIds: person.serviceIds.filter((id) => !removed.has(id)),
      })),
    })
  }
  return (
    <section className={`ob2-eval${selected ? ' is-selected' : ''}`} aria-label="Avaliação">
      <div className="ob2-eval-head">
        <span className="ob2-eval-icon" aria-hidden>
          <ClipboardCheck size={22} />
        </span>
        <div>
          <span className="ob2-eval-kicker">Primeira visita</span>
          <h3>Quer oferecer Avaliação?</h3>
          <small>{formatDuration(evaluationItem.duracao_minutos)} · sugestão: sem custo</small>
        </div>
      </div>
      <p>
        Uma só para todo o espaço: você conhece a cliente e o objetivo antes de indicar o
        atendimento.
      </p>
      <ul className="ob2-eval-points">
        <li>
          Não é um tratamento: fica <strong>fora da lista de serviços</strong> do painel, mas
          continua na agenda.
        </li>
        <li>
          No site, o agendamento começa pela avaliação, e a cliente pode escolher outro serviço se
          preferir.
        </li>
        <li>Duração e valor você ajusta aqui embaixo ou depois, no painel.</li>
      </ul>
      <Button
        className={`ob2-eval-toggle${selected ? ' is-selected' : ''}`}
        variant="ghost"
        aria-pressed={selected}
        isDisabled={!selected && payload.services.length >= 80}
        onPress={toggle}
      >
        {selected ? <Check size={17} aria-hidden /> : <Plus size={17} aria-hidden />}
        {selected ? 'Avaliação oferecida no site' : 'Oferecer avaliação'}
      </Button>
    </section>
  )
}

const foldText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

export function CatalogStep({
  payload,
  setPayload,
  error,
  fieldErrors = {},
  footer,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
  error: string
  fieldErrors?: FieldErrors
  footer: ReactNode
}) {
  const [area, setArea] = useState<string | null>(null)
  const custom = useOverlayState()
  const [customName, setCustomName] = useState('')
  const [query, setQuery] = useState('')
  const selectedNames = new Set(payload.services.map((service) => service.name))

  function toggle(item: Parameters<typeof serviceFromCatalog>[0]) {
    if (selectedNames.has(item.nome)) {
      const services = payload.services.filter((service) => service.name !== item.nome)
      setPayload({
        ...payload,
        services,
        occupations: payload.occupations.filter((category) =>
          services.some((service) => service.category === category),
        ),
      })
      return
    }
    setPayload({
      ...payload,
      occupations: [...new Set([...payload.occupations, item.categoria])],
      services: [...payload.services, serviceFromCatalog(item, payload.clinic.defaultAudience)],
    })
  }

  function addCustom() {
    const name = customName.trim()
    if (!name || !area || payload.services.length >= 80) return
    if (selectedNames.has(name)) {
      setCustomName('')
      custom.close()
      return
    }
    setPayload({
      ...payload,
      occupations: [...new Set([...payload.occupations, area])],
      services: [
        ...payload.services,
        {
          id: crypto.randomUUID(),
          category: area,
          name,
          description: '',
          durationMinutes: 60,
          priceCents: 0,
          priceType: 'quote',
          bookingMode: 'instant',
          audience: payload.clinic.defaultAudience,
          sensitive: false,
          resourceName: '',
          cancellationHours: null,
        },
      ],
    })
    setCustomName('')
    custom.close()
  }

  const items = area ? servicesInCategory(area) : []
  const term = foldText(query)
  // The search looks across every area, so there is no need to know where a service lives.
  const matches = term
    ? categories
        .map((category) => ({
          category,
          items: servicesInCategory(category).filter((item) => foldText(item.nome).includes(term)),
        }))
        .filter((group) => group.items.length)
    : []
  const picked = selectedByCategory(payload.services)
  const room = Math.max(0, 80 - payload.services.length)
  const unmarked = items.filter((item) => !selectedNames.has(item.nome))
  const canSelectAll = unmarked.length > 0 && room > 0

  function selectAllInArea() {
    if (!area || !canSelectAll) return
    const adding = unmarked
      .slice(0, room)
      .map((item) => serviceFromCatalog(item, payload.clinic.defaultAudience))
    setPayload({
      ...payload,
      occupations: [...new Set([...payload.occupations, area])],
      services: [...payload.services, ...adding],
    })
  }
  const serviceCard = (item: Parameters<typeof serviceFromCatalog>[0]) => {
    const selected = selectedNames.has(item.nome)
    return (
      <ChoiceCard
        selected={selected}
        icon={selected ? <Check size={18} /> : <Plus size={18} />}
        title={item.nome}
        badge={catalogItemIsSensitive(item) ? 'Íntimo' : undefined}
        detail={`${formatDuration(item.duracao_minutos)} · sugestão ${formatMoney(Math.round(item.preco_sugerido_brl * 100))}`}
        onPress={() => toggle(item)}
      />
    )
  }
  return (
    <div className="ob2-stack">
      <SectionIssue
        title="Serviços da agenda"
        required
        field="services"
        error={fieldErrors.services}
      />
      <div className="ob2-catalog has-picked">
        <div className="ob2-catalog-main">
          <GlassField
            label="Buscar serviço"
            icon={<Search size={18} />}
            value={query}
            placeholder="Ex.: limpeza de pele, escova, massagem"
            onChange={setQuery}
            suffix={
              query ? (
                <Button
                  className="ob2-search-clear"
                  variant="ghost"
                  isIconOnly
                  aria-label="Limpar busca"
                  onPress={() => setQuery('')}
                >
                  <X size={16} />
                </Button>
              ) : undefined
            }
          />
          {term ? (
            matches.length ? (
              matches.map((group) => (
                <section className="ob2-detail-section" key={group.category}>
                  <h2 className="ob2-detail-category">{group.category}</h2>
                  <div className="ob2-services">
                    {group.items.map((item) => (
                      <Fragment key={item.nome}>{serviceCard(item)}</Fragment>
                    ))}
                  </div>
                </section>
              ))
            ) : (
              <div className="ob2-search-empty">
                <p className="ob2-copy">Nenhum serviço com esse nome.</p>
                {area ? (
                  <Button
                    className="ob2-quiet"
                    variant="ghost"
                    isDisabled={payload.services.length >= 80}
                    onPress={() => {
                      setCustomName(query.trim())
                      setQuery('')
                      custom.open()
                    }}
                  >
                    <Plus size={16} /> Criar em {area}
                  </Button>
                ) : (
                  <p className="ob2-copy">Para criar o seu, limpe a busca e escolha uma área.</p>
                )}
              </div>
            )
          ) : area ? (
            <>
              <Card className="ob2-panel ob2-guide-card">
                <Card.Content className="ob2-guide-body">
                  <span className="ob2-guide-icon" aria-hidden>
                    <Check size={18} />
                  </span>
                  <p className="ob2-guide-copy">
                    Marque os atendimentos de {area}. Para seguir, volte a{' '}
                    <TextLink
                      className="ob2-areas-link"
                      href="#todas-as-areas"
                      onClick={(event) => {
                        event.preventDefault()
                        setArea(null)
                      }}
                    >
                      todas as áreas
                      <TextLink.Icon />
                    </TextLink>
                    .
                  </p>
                  <Button
                    className="ob2-exit ob2-guide-all"
                    variant="ghost"
                    isDisabled={!canSelectAll}
                    onPress={selectAllInArea}
                  >
                    <ListChecks size={16} />
                    Marcar todos
                  </Button>
                </Card.Content>
              </Card>
              <div className="ob2-services">
                {items.map((item, index) => (
                  <Fragment key={item.nome}>
                    {index > 0 && item.grupo !== items[index - 1]?.grupo ? (
                      <div className="ob2-catalog-divider">
                        <Separator />
                      </div>
                    ) : null}
                    {serviceCard(item)}
                  </Fragment>
                ))}
                <Button
                  className="ob2-choice ob2-add-service"
                  variant="ghost"
                  onPress={custom.open}
                  isDisabled={payload.services.length >= 80}
                >
                  <span className="ob2-choice-icon ob2-add-service-icon" aria-hidden>
                    <Plus size={18} />
                  </span>
                  <span className="ob2-choice-copy">
                    <strong>Adicionar serviço</strong>
                    <small>Não achou na lista? Crie o seu.</small>
                  </span>
                </Button>
              </div>
            </>
          ) : (
            <div className="ob2-categories">
              {categories.map((category) => {
                const art = categoryArtSrc(category)
                const count = payload.services.filter(
                  (service) => service.category === category,
                ).length
                return (
                  <ChoiceCard
                    key={category}
                    className="ob2-category-card"
                    icon={
                      art ? (
                        <Image
                          className="ob2-category-icon"
                          src={art}
                          alt=""
                          width={512}
                          height={512}
                        />
                      ) : (
                        <Scissors size={18} />
                      )
                    }
                    title={category}
                    detail={count ? `${count} na agenda` : 'Ver serviços'}
                    selected={count > 0}
                    onPress={() => setArea(category)}
                  />
                )
              })}
            </div>
          )}
        </div>
        <div className="ob2-catalog-side">
          <ServiceImport payload={payload} setPayload={setPayload} />
          {picked.length > 0 && (
            <aside className="ob2-picked" aria-label="Serviços selecionados">
              <strong>Na agenda</strong>
              <ScrollShadow className="ob2-picked-scroll" orientation="vertical" hideScrollBar>
                <div className="ob2-picked-groups">
                  {picked.map((group) => (
                    <div className="ob2-picked-group" key={group.category}>
                      <div className="ob2-picked-head">
                        <span>{group.category}</span>
                        <b>{group.names.length}</b>
                      </div>
                      <ul>
                        {group.names.map((name) => (
                          <li key={name}>{name}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </ScrollShadow>
            </aside>
          )}
        </div>
      </div>
      <p className="ob2-catalog-note">
        {payload.services.length === 0
          ? 'Escolha pelo menos um serviço para a agenda nascer com horário.'
          : `${payload.services.length} serviço${payload.services.length === 1 ? '' : 's'} na agenda. Os preços ainda são sugestão.`}
      </p>
      {area && !term ? (
        <>
          {error ? (
            <p className="ob2-error" role="alert">
              {error}
            </p>
          ) : null}
          <Button className="ob2-cta" fullWidth onPress={() => setArea(null)}>
            Todas as áreas
          </Button>
        </>
      ) : (
        <StepEnd error={error} footer={footer} />
      )}
      <BlurDrawer
        state={custom}
        placement="bottom"
        title={area ? `Adicionar serviço · ${area}` : 'Adicionar serviço'}
        footer={
          <Button
            className="ob2-cta"
            fullWidth
            onPress={addCustom}
            isDisabled={!customName.trim() || !area}
          >
            Adicionar à agenda
          </Button>
        }
      >
        <p className="ob2-copy">
          Este atendimento entra em <strong>{area}</strong>. Duração e preço você ajusta na etapa
          seguinte.
        </p>
        <GlassField
          label="Nome do serviço"
          icon={<Plus size={18} />}
          value={customName}
          placeholder="Nome do atendimento"
          onChange={setCustomName}
        />
      </BlurDrawer>
    </div>
  )
}

export function ServicesStep({
  payload,
  setPayload,
  error,
  fieldErrors = {},
  footer,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
  error: string
  fieldErrors?: FieldErrors
  footer: ReactNode
}) {
  const editor = useOverlayState()
  const continueSlot = useRef<HTMLDivElement>(null)
  const [continueDocked, setContinueDocked] = useState(false)
  const [index, setIndex] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const service = index != null ? payload.services[index] : undefined
  const visibleServices = payload.services
    .map((item, position) => ({ item, position }))
    .filter(({ item }) => foldText(item.name).includes(foldText(query)))

  function updateAt(position: number, patch: Partial<Service>) {
    setPayload({
      ...payload,
      services: payload.services.map((item, current) =>
        current === position ? { ...item, ...patch } : item,
      ),
    })
  }

  function update(patch: Partial<Service>) {
    if (index == null) return
    updateAt(index, patch)
  }

  function open(position: number) {
    setPayload({
      ...payload,
      services: payload.services.map((item, current) =>
        current === position
          ? {
              ...item,
              durationMinutes: item.durationMinutes < 30 ? 30 : item.durationMinutes,
              priceType: item.priceType === 'from' ? 'fixed' : item.priceType,
            }
          : item,
      ),
    })
    setIndex(position)
    editor.open()
  }

  useEffect(() => {
    const slot = continueSlot.current
    if (!slot) return
    const update = () => {
      const top = slot.getBoundingClientRect().top
      setContinueDocked(top <= window.innerHeight - 24)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [payload.services.length, query])

  const durations = service
    ? durationChoices.includes(service.durationMinutes)
      ? durationChoices
      : [...durationChoices, service.durationMinutes].sort((left, right) => left - right)
    : durationChoices

  return (
    <div className="ob2-services-step">
      <div className="ob2-services-step-body ob2-stack">
        <GlassField
          label="Buscar serviço"
          icon={<Search size={18} />}
          value={query}
          placeholder="Nome do atendimento"
          onChange={setQuery}
        />
        {query.trim() ? null : <EvaluationCard payload={payload} setPayload={setPayload} />}
        <SpecialTreatments payload={payload} setPayload={setPayload} />
        {payload.clinic.homeService && payload.services.length ? (
          <p className="ob2-home-hint">
            <House size={16} aria-hidden /> Você atende em domicílio: toque em “Fazer também em
            domicílio?” nos serviços que podem ser feitos na casa da cliente.
          </p>
        ) : null}
        {payload.services.length === 0 ? (
          <p className="ob2-copy">Volte ao catálogo e escolha pelo menos um serviço.</p>
        ) : visibleServices.length === 0 ? (
          <p className="ob2-copy">Nenhum serviço com esse nome.</p>
        ) : (
          <div className="ob2-stack">
            {groupIndexedServices(visibleServices).map((group) => (
              <section className="ob2-detail-section" key={group.category}>
                <h2 className="ob2-detail-category">{group.category}</h2>
                <div className="ob2-detail-grid">
                  {group.entries.map(({ item, position }) => (
                    <div data-field={`service-${item.id}`} key={item.id}>
                      <Card
                        className={`ob2-panel${item.bookingMode === 'manual_release' ? ' ob2-special-service' : ''}`}
                      >
                        <Card.Content className="ob2-summary">
                          {fieldErrors[`service-${item.id}`] ? (
                            <p className="ob2-field-error" role="alert">
                              {fieldErrors[`service-${item.id}`]}
                            </p>
                          ) : null}
                          {item.bookingMode === 'manual_release' ? (
                            <span className="ob2-special-badge">
                              <Star size={16} fill="currentColor" aria-hidden /> Especial
                            </span>
                          ) : null}
                          {item.evaluation ? (
                            <span className="ob2-special-badge ob2-eval-badge">
                              <ClipboardCheck size={16} aria-hidden /> Primeira visita · site
                            </span>
                          ) : null}
                          <strong>{item.name}</strong>
                          {item.bookingMode === 'manual_release' && item.resourceName ? (
                            <span className="ob2-special-resource">{item.resourceName}</span>
                          ) : null}
                          <p className="ob2-detail-duration">
                            <Clock3 size={16} aria-hidden />
                            {formatDuration(item.durationMinutes)}
                          </p>
                          <b>{priceLabel(item)}</b>
                          {payload.clinic.homeService ? (
                            <button
                              type="button"
                              className="ob2-home-toggle"
                              aria-pressed={item.homeAvailable === true}
                              onClick={() =>
                                updateAt(position, { homeAvailable: item.homeAvailable !== true })
                              }
                            >
                              <House size={15} aria-hidden />
                              {item.homeAvailable
                                ? 'Também em domicílio'
                                : 'Fazer também em domicílio?'}
                            </button>
                          ) : null}
                          <Button
                            className="ob2-quiet"
                            variant="ghost"
                            onPress={() => open(position)}
                          >
                            Ajustar este serviço
                          </Button>
                        </Card.Content>
                      </Card>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
      <div ref={continueSlot} className="ob2-continue-slot">
        {continueDocked && !editor.isOpen ? (
          <div className="ob2-continue-inline">
            <StepEnd error={error} footer={footer} />
          </div>
        ) : null}
      </div>
      {!continueDocked ? (
        <div className={editor.isOpen ? 'ob2-float-continue is-hidden' : 'ob2-float-continue'}>
          <StepEnd error={error} footer={footer} />
        </div>
      ) : null}
      <BlurDrawer state={editor} placement="bottom" title={service?.name || 'Ajustar serviço'}>
        {service && index != null ? (
          <>
            <GlassField
              label="Nome do serviço"
              icon={<Scissors size={18} />}
              value={service.name}
              required
              field={`service-${service.id}`}
              error={
                fieldErrors[`service-${service.id}`]?.includes('nome')
                  ? fieldErrors[`service-${service.id}`]
                  : undefined
              }
              onChange={(value) => update({ name: value })}
            />
            <Separator />
            <GlassSelect
              label="Como cobrar"
              menu="ice"
              icon={<Banknote size={18} />}
              value={service.priceType === 'from' ? 'fixed' : service.priceType}
              options={priceOptions}
              onChange={(value) => update({ priceType: value as Service['priceType'] })}
            />
            <GlassField
              label="Preço"
              icon={<Banknote size={18} />}
              inputMode="decimal"
              isDisabled={service.priceType === 'quote'}
              value={service.priceType === 'quote' ? '' : formatMoneyAmount(service.priceCents)}
              placeholder="0,00"
              onChange={(value) => update({ priceCents: parseMoneyInput(value) })}
            />
            <GlassSelect
              label="Quanto tempo dura"
              menu="ice"
              icon={<Clock3 size={18} />}
              value={String(service.durationMinutes)}
              options={durations.map((minutes) => ({
                id: String(minutes),
                label: formatDuration(minutes),
              }))}
              onChange={(value) => update({ durationMinutes: Number(value) })}
            />
            <p className="ob2-duration-note">
              Cada horário da agenda vai até 5 horas. Se o trabalho passa disso, como uma tatuagem
              ou um procedimento longo, a divisão em sessões fica para depois do cadastro, no
              painel: um atendimento para cada sessão, reunidos em um pacote.
            </p>
            <Separator />
            <p className="ob2-copy">Público atendido</p>
            <AudienceChoices
              value={
                serviceIsIntimate(service) && service.audienceChosen !== true
                  ? undefined
                  : service.audience
              }
              onChange={(audience) => update({ audience, audienceChosen: true })}
            />
            <Button
              className="ob2-remove-service"
              onPress={() => {
                setPayload({
                  ...payload,
                  services: payload.services.filter((_, position) => position !== index),
                })
                setIndex(null)
                editor.close()
              }}
            >
              <Trash2 size={16} /> Remover serviço
            </Button>
          </>
        ) : null}
      </BlurDrawer>
    </div>
  )
}

type ProfessionalDraft = Omit<Professional, 'audience'> & { audience?: Audience }

function emptyProfessionalDraft(payload: Payload): ProfessionalDraft {
  const clinicAudience = payload.clinic.defaultAudience || 'all'
  const audience = clinicServesSingleGender(clinicAudience) ? clinicAudience : undefined
  return {
    id: '',
    name: '',
    role: '',
    gender: 'female',
    audience,
    serviceNames: payload.services.map((service) => service.name).filter((name) => name.trim()),
    serviceIds: payload.services.map((service) => service.id),
    serviceAudiences: syncIntimateServiceAudiences(payload.services, audience),
  }
}

export function TeamStep({
  payload,
  setPayload,
  error,
  fieldErrors = {},
  footer,
  onUploadingChange,
  preview = false,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
  error: string
  fieldErrors?: FieldErrors
  footer: ReactNode
  onUploadingChange?: (busy: boolean) => void
  preview?: boolean
}) {
  const { clinic } = useClinic()
  const staff = useStaff()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [index, setIndex] = useState<number | null>(null)
  const [draft, setDraft] = useState<ProfessionalDraft>(() => emptyProfessionalDraft(payload))
  const draftRef = useRef(draft)
  useEffect(() => {
    draftRef.current = draft
  }, [draft])
  const [formErrors, setFormErrors] = useState<{
    name?: string
    role?: string
    gender?: string
    audience?: string
    commission?: string
  }>({})
  const [photoUploading, setPhotoUploading] = useState(false)
  const singleGenderClinic = clinicServesSingleGender(payload.clinic.defaultAudience)

  function setMode(mode: 'solo' | 'team') {
    setPayload({
      ...payload,
      teamMode: mode,
      professionals:
        mode === 'solo'
          ? [
              {
                id: payload.professionals[0]?.id || crypto.randomUUID(),
                name: payload.ownerName.trim() || 'Você',
                role: 'Proprietária / profissional',
                gender: 'female',
                audience: payload.clinic.defaultAudience,
                serviceNames: payload.services
                  .map((service) => service.name)
                  .filter((name) => name.trim()),
                serviceIds: payload.services.map((service) => service.id),
                serviceAudiences: intimateAudiencesFor(payload.services),
              },
            ]
          : [],
    })
  }

  function openEditor(position: number | null) {
    if (position == null) {
      setDraft({ ...emptyProfessionalDraft(payload), id: crypto.randomUUID() })
    } else {
      setDraft({ ...payload.professionals[position] })
    }
    setIndex(position)
    setFormErrors({})
    setDialogOpen(true)
  }

  function patchDraft(patch: Partial<ProfessionalDraft>) {
    setDraft((current) => {
      const next = { ...current, ...patch }
      draftRef.current = next
      return next
    })
    setFormErrors({})
  }

  function validateDraft() {
    const next: {
      name?: string
      role?: string
      gender?: string
      audience?: string
      commission?: string
    } = {}
    if (!draft.name.trim()) next.name = 'Informe o nome da profissional.'
    if (!draft.role.trim()) next.role = 'Informe a função ou especialidade.'
    if (draft.commissionBps === 0) next.commission = 'Informe o percentual da comissão.'
    if (draft.gender !== 'female' && draft.gender !== 'male') next.gender = 'Escolha o sexo.'
    if (!singleGenderClinic && !isAudience(draft.audience))
      next.audience = 'Escolha o público atendido.'
    setFormErrors(next)
    const message =
      next.name && next.role
        ? 'Informe o nome e a função.'
        : next.name || next.role || next.gender || next.audience || next.commission
    if (message) toast.danger(message, { timeout: 5000 })
    return !message
  }

  function saveDraft() {
    if (photoUploading) return
    const currentDraft = draftRef.current
    if (!validateDraft()) return
    const saved: Professional = {
      ...currentDraft,
      name: currentDraft.name.trim(),
      role: currentDraft.role.trim(),
      audience:
        currentDraft.audience ??
        (clinicServesSingleGender(payload.clinic.defaultAudience)
          ? payload.clinic.defaultAudience
          : 'all'),
    }
    if (index == null) {
      setPayload({ ...payload, professionals: [...payload.professionals, saved] })
    } else {
      setPayload({
        ...payload,
        professionals: payload.professionals.map((item, position) =>
          position === index ? saved : item,
        ),
      })
    }
    setDialogOpen(false)
    setIndex(null)
  }

  function removeAt(position: number) {
    setPayload({
      ...payload,
      professionals: payload.professionals.filter((_, current) => current !== position),
    })
    setDialogOpen(false)
    setIndex(null)
  }

  const intimateServices = payload.services.filter((service) => serviceIsIntimate(service))
  const assignedIntimate = intimateServices.filter((service) =>
    draft.serviceIds.includes(service.id),
  )

  function setAudience(audience: Audience) {
    setDraft((current) => {
      if (current.audience === audience) return current
      const next = {
        ...current,
        audience,
        serviceAudiences: syncIntimateServiceAudiences(
          payload.services,
          audience,
          current.serviceAudiences,
        ),
      }
      draftRef.current = next
      return next
    })
    setFormErrors({})
  }

  function setIntimateAudience(serviceId: string, audience: Audience) {
    patchDraft({ serviceAudiences: { ...draft.serviceAudiences, [serviceId]: audience } })
  }

  function draftForServiceAudience(): Professional {
    return {
      ...draft,
      audience: draft.audience ?? payload.clinic.defaultAudience ?? 'all',
    }
  }

  return (
    <div className="ob2-stack">
      <div className="ob2-grid">
        <ChoiceCard
          title="Somente eu"
          detail="Você realiza todos os serviços"
          icon={<UserRound size={18} />}
          selected={payload.teamMode === 'solo'}
          selection="single"
          onPress={() => setMode('solo')}
        />
        <ChoiceCard
          title="Tenho equipe"
          detail="Cada pessoa com seus atendimentos"
          icon={<UserRound size={18} />}
          selected={payload.teamMode === 'team'}
          selection="single"
          onPress={() => setMode('team')}
        />
      </div>
      {fieldErrors.team ? (
        <p className="ob2-field-error" role="alert" data-field="team">
          {fieldErrors.team}
        </p>
      ) : null}
      {payload.teamMode === 'solo' ? (
        <>
          <Card className="ob2-panel">
            <Card.Content>
              <p className="ob2-copy">
                <strong>{payload.ownerName || 'Você'}</strong> entra como profissional principal.{' '}
                {payload.services.length === 1
                  ? 'O serviço escolhido fica vinculado a você.'
                  : `Os ${payload.services.length} serviços escolhidos ficam vinculados a você.`}{' '}
                {intimateServices.length > 0
                  ? 'Confirme o público dos serviços íntimos abaixo. '
                  : ''}
                Convites de recepção continuam para o painel.
              </p>
            </Card.Content>
          </Card>
          {payload.professionals[0] ? (
            <CommissionField
              key={payload.professionals[0].id}
              value={payload.professionals[0].commissionBps ?? null}
              showError={Boolean(fieldErrors.commission)}
              onChange={(commissionBps) =>
                setPayload({
                  ...payload,
                  professionals: payload.professionals.map((person, i) =>
                    i === 0 ? { ...person, commissionBps } : person,
                  ),
                })
              }
            />
          ) : null}
          {fieldErrors.intimate ? (
            <SectionIssue
              title="Público dos atendimentos íntimos"
              required
              error={fieldErrors.intimate}
            />
          ) : null}
          <IntimateAudienceCards
            services={intimateServices}
            required
            labels="named"
            errorFor={(service) => fieldErrors[`audience-${service.id}`]}
            audienceFor={(service) => (service.audienceChosen ? service.audience : undefined)}
            question="Qual é o público padrão deste serviço?"
            onChange={(service, audience) =>
              setPayload({
                ...payload,
                services: payload.services.map((item) =>
                  item.id === service.id ? { ...item, audience, audienceChosen: true } : item,
                ),
              })
            }
          />
        </>
      ) : (
        <>
          {payload.professionals.length > 0 ? (
            <div className="ob2-pro-grid">
              {payload.professionals.map((item, position) => (
                <Button
                  key={item.id}
                  className="ob2-pro-card"
                  variant="ghost"
                  onPress={() => openEditor(position)}
                >
                  <Image
                    className="ob2-pro-card-avatar"
                    src={item.photoUrl || professionalAvatarSrc[item.gender]}
                    alt=""
                    width={512}
                    height={512}
                  />
                  <span className="ob2-pro-card-copy">
                    <strong>{item.name}</strong>
                    <small>
                      {item.role} · {item.serviceIds.length}{' '}
                      {item.serviceIds.length === 1 ? 'serviço' : 'serviços'}
                    </small>
                  </span>
                </Button>
              ))}
            </div>
          ) : null}
          <Button className="ob2-add-pro" variant="ghost" onPress={() => openEditor(null)}>
            <span className="ob2-add-pro-icon" aria-hidden>
              <UserPlus size={22} />
            </span>
            <span className="ob2-add-pro-copy">
              <strong>Adicionar profissional</strong>
              <small>Nome, função e o que esta pessoa atende</small>
            </span>
          </Button>
          <p className="ob2-copy">
            Contas, convites e permissões de recepção ou financeiro ficam para depois, com acesso
            individual.
          </p>
        </>
      )}
      <StepEnd error={error} footer={footer} />
      <BlurDialog
        isOpen={dialogOpen}
        onOpenChange={(open) => {
          if (!open && photoUploading) return
          setDialogOpen(open)
          if (!open) setIndex(null)
        }}
        className="ob2-pro-dialog"
        title={index == null ? 'Nova profissional' : draft.name.trim() || 'Profissional'}
        description="Identificação, público atendido e serviços desta pessoa na clínica."
        footer={
          <>
            {index != null ? (
              <Button className="ob2-quiet" variant="danger-soft" onPress={() => removeAt(index)}>
                <Trash2 size={16} /> Remover
              </Button>
            ) : null}
            <Button className="ob2-cta" isDisabled={photoUploading} onPress={saveDraft}>
              {photoUploading ? 'Enviando foto…' : 'Salvar profissional'}
            </Button>
          </>
        }
      >
        <div className="ob2-pro-identity">
          <ProfessionalPhotoField
            gender={draft.gender}
            previewOnly={preview}
            preview={draft.photoUrl ?? draft.photoPreview ?? null}
            onPreviewChange={(preview) =>
              patchDraft(
                preview
                  ? { photoPreview: preview }
                  : { photoPreview: undefined, photoUrl: undefined, photoAssetId: undefined },
              )
            }
            onFile={async (file) => {
              onUploadingChange?.(true)
              setPhotoUploading(true)
              try {
                if (preview) {
                  const photoUrl = await localImagePreview(file)
                  patchDraft({ photoUrl, photoAssetId: undefined, photoPreview: undefined })
                  return
                }
                if (!staff.user) throw new Error('Sua sessão expirou. Entre novamente.')
                const result = await uploadClinicMedia({
                  clinicId: clinic.id,
                  token: await staff.user.getIdToken(),
                  kind: 'professional_photo',
                  subjectRef: draft.id,
                  file,
                })
                patchDraft({
                  photoAssetId: result.asset.id,
                  photoUrl: result.asset.largeUrl,
                  photoPreview: undefined,
                })
              } finally {
                setPhotoUploading(false)
                onUploadingChange?.(false)
              }
            }}
          />
          <div className="ob2-pro-identity-main">
            <div className="ob2-dialog-fields ob2-dialog-fields--split">
              <div className="ob2-dialog-field">
                <GlassField
                  label="Nome"
                  icon={<UserRound size={18} />}
                  value={draft.name}
                  placeholder="Nome completo"
                  required
                  error={formErrors.name}
                  onChange={(value) => patchDraft({ name: value })}
                />
              </div>
              <div className="ob2-dialog-field">
                <GlassField
                  label="Função"
                  icon={<Briefcase size={18} />}
                  value={draft.role}
                  placeholder="Cargo ou especialidade"
                  required
                  error={formErrors.role}
                  onChange={(value) => patchDraft({ role: value })}
                />
              </div>
            </div>
            <div className="ob2-pro-gender" data-field="gender">
              <p className="ob2-dialog-section">
                Sexo
                <RequiredMark />
              </p>
              <div className="ob2-gender-grid">
                {(
                  [
                    { id: 'female' as const, label: 'Feminino' },
                    { id: 'male' as const, label: 'Masculino' },
                  ] as const
                ).map((option) => (
                  <Button
                    key={option.id}
                    className={[
                      'ob2-gender-choice',
                      draft.gender === option.id ? 'is-selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    variant="ghost"
                    aria-pressed={draft.gender === option.id}
                    onPress={() => patchDraft({ gender: option.id })}
                  >
                    <Image
                      className="ob2-gender-avatar"
                      src={professionalAvatarSrc[option.id]}
                      alt=""
                      width={512}
                      height={512}
                    />
                    <span>{option.label}</span>
                    <span className="ob2-choice-mark is-single" aria-hidden />
                  </Button>
                ))}
              </div>
              {formErrors.gender ? (
                <p className="ob2-field-error" role="alert">
                  {formErrors.gender}
                </p>
              ) : null}
            </div>
          </div>
        </div>
        <div className="ob2-pro-section">
          <CommissionField
            key={draft.id}
            value={draft.commissionBps ?? null}
            showError={Boolean(formErrors.commission)}
            onChange={(commissionBps) => patchDraft({ commissionBps })}
          />
        </div>
        {payload.clinic.homeService ? (
          <div className="ob2-pro-section">
            <Checkbox
              isSelected={draft.homeVisit === true}
              onChange={(homeVisit) => patchDraft({ homeVisit })}
            >
              <Checkbox.Content>
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label>Atende em domicílio (vai até a casa da cliente)</Label>
              </Checkbox.Content>
            </Checkbox>
          </div>
        ) : null}
        <div className="ob2-pro-section">
          <p className="ob2-dialog-section">
            Público atendido
            {singleGenderClinic ? null : <RequiredMark />}
          </p>
          <AudienceChoices
            layout="inline"
            value={draft.audience}
            onChange={(audience) => setAudience(audience)}
          />
          {formErrors.audience ? (
            <p className="ob2-field-error" role="alert">
              {formErrors.audience}
            </p>
          ) : null}
          <IntimateAudienceCards
            services={assignedIntimate}
            labels="full"
            audienceFor={(service) => effectiveServiceAudience(draftForServiceAudience(), service)}
            question="Qual público esta pessoa atende neste serviço?"
            onChange={(service, audience) => setIntimateAudience(service.id, audience)}
          />
        </div>
        <div className="ob2-pro-section">
          <p className="ob2-dialog-section">Serviços</p>
          <p className="ob2-dialog-hint">Marque o que esta pessoa realiza na clínica.</p>
          {groupServicesByCategory(payload.services).map((group) => {
            const categoryNames = group.services.map((service) => service.name)
            const categoryIds = group.services.map((service) => service.id)
            const selectedInCategory = categoryIds.filter((id) => draft.serviceIds.includes(id))
            const allInCategorySelected =
              categoryNames.length > 0 && selectedInCategory.length === categoryNames.length

            return (
              <div className="ob2-service-group ob2-service-group-card" key={group.category}>
                <div className="ob2-service-group-head">
                  <Checkbox
                    className="ob2-service-group-toggle"
                    isSelected={allInCategorySelected}
                    onChange={(isSelected) => {
                      const namesInCategory = new Set(categoryNames)
                      const idsInCategory = new Set(categoryIds)
                      patchDraft({
                        serviceNames: isSelected
                          ? [...new Set([...draft.serviceNames, ...categoryNames])]
                          : draft.serviceNames.filter((name) => !namesInCategory.has(name)),
                        serviceIds: isSelected
                          ? [...new Set([...draft.serviceIds, ...categoryIds])]
                          : draft.serviceIds.filter((id) => !idsInCategory.has(id)),
                      })
                    }}
                  >
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <Label className="ob2-service-group-title">{group.category}</Label>
                    </Checkbox.Content>
                  </Checkbox>
                  <span className="ob2-service-group-meta">
                    {allInCategorySelected
                      ? 'Todos'
                      : selectedInCategory.length > 0
                        ? `${selectedInCategory.length}/${categoryNames.length}`
                        : 'Marcar todos'}
                  </span>
                </div>
                <div className="ob2-checks ob2-service-group-items">
                  {group.services.map((service) => {
                    const selected = draft.serviceIds.includes(service.id)
                    const audience = effectiveServiceAudience(draftForServiceAudience(), service)
                    return (
                      <div
                        className={
                          serviceIsIntimate(service)
                            ? 'ob2-service-line is-intimate'
                            : 'ob2-service-line'
                        }
                        key={service.id}
                      >
                        <Checkbox
                          isSelected={selected}
                          onChange={(isSelected) =>
                            patchDraft({
                              serviceNames: isSelected
                                ? [...draft.serviceNames, service.name]
                                : draft.serviceNames.filter((name) => name !== service.name),
                              serviceIds: isSelected
                                ? [...draft.serviceIds, service.id]
                                : draft.serviceIds.filter((id) => id !== service.id),
                            })
                          }
                        >
                          <Checkbox.Content>
                            <Checkbox.Control>
                              <Checkbox.Indicator />
                            </Checkbox.Control>
                            <Label>
                              {service.name}
                              {serviceIsIntimate(service) ? (
                                <span className="ob2-intimate-badge">
                                  {selected ? audienceLabel(audience) : 'Íntimo'}
                                </span>
                              ) : null}
                            </Label>
                          </Checkbox.Content>
                        </Checkbox>
                        {serviceIsIntimate(service) && selected ? (
                          <AudienceChoices
                            layout="inline"
                            labels="short"
                            value={audience}
                            onChange={(next) => setIntimateAudience(service.id, next)}
                          />
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </BlurDialog>
    </div>
  )
}

function formatCep(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8)
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits
}

function addressSummary(clinic: Payload['clinic']) {
  const place = [clinic.addressLine, clinic.addressNumber]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ')
  const district = clinic.addressDistrict.trim()
  if (!place) return 'Endereço'
  return district ? `${place} - ${district}` : place
}

export function ScheduleStep({
  payload,
  setPayload,
  error,
  fieldErrors = {},
  footer,
}: {
  payload: Payload
  setPayload: (value: Payload) => void
  error: string
  fieldErrors?: FieldErrors
  footer: ReactNode
}) {
  const staff = useStaff()
  const [cepBusy, setCepBusy] = useState(false)
  const [cepError, setCepError] = useState('')
  const [closing, setClosing] = useState(false)
  const payloadRef = useRef(payload)
  const lookedUpCep = useRef('')
  const lookupRequest = useRef(0)
  useEffect(() => {
    payloadRef.current = payload
  }, [payload])
  const changeClinic = (key: keyof Payload['clinic'], value: string) =>
    setPayload({ ...payload, clinic: { ...payload.clinic, [key]: value } })
  const [open, setOpen] = useState(payload.clinic.addressLine.trim() === '')
  const revealed =
    open ||
    Boolean(
      fieldErrors.postalCode ||
      fieldErrors.addressLine ||
      fieldErrors.addressNumber ||
      fieldErrors.addressDistrict ||
      fieldErrors.city ||
      fieldErrors.state,
    )
  const summary = addressSummary(payload.clinic)
  async function lookupPostalCode(raw?: string) {
    const current = payloadRef.current
    const cep = (raw ?? current.clinic.postalCode).replace(/\D/g, '')
    if (cep.length !== 8 || !staff.user) {
      setCepError('Informe os 8 números do CEP.')
      return
    }
    const request = ++lookupRequest.current
    setCepBusy(true)
    setCepError('')
    try {
      const response = await fetch(`/api/address/postal-code/${cep}`, {
        headers: { authorization: `Bearer ${await staff.user.getIdToken()}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      })
      if (request !== lookupRequest.current) return
      if (!response.ok) throw new Error('Not found')
      const data: {
        address: {
          postalCode: string
          street: string
          district: string
          city: string
          state: string
        }
      } = await response.json()
      const latest = payloadRef.current
      if (request !== lookupRequest.current) return
      lookedUpCep.current = cep
      setPayload({
        ...latest,
        clinic: {
          ...latest.clinic,
          postalCode: formatCep(data.address.postalCode || cep),
          addressLine: data.address.street || latest.clinic.addressLine,
          addressDistrict: data.address.district || latest.clinic.addressDistrict,
          city: data.address.city || latest.clinic.city,
          state: data.address.state || latest.clinic.state,
        },
      })
    } catch {
      if (request !== lookupRequest.current) return
      lookedUpCep.current = ''
      setCepError('CEP não encontrado agora. Você pode preencher o endereço manualmente.')
    } finally {
      if (request === lookupRequest.current) setCepBusy(false)
    }
  }
  const autoLookupPostalCode = useEffectEvent(lookupPostalCode)
  useEffect(() => {
    const cep = payload.clinic.postalCode.replace(/\D/g, '')
    if (cep.length !== 8 || cep === lookedUpCep.current) return
    const timer = window.setTimeout(() => {
      void autoLookupPostalCode(cep)
    }, 280)
    return () => window.clearTimeout(timer)
  }, [payload.clinic.postalCode])
  function collapseAddress() {
    if (closing) return
    setClosing(true)
    window.setTimeout(() => {
      setOpen(false)
      setClosing(false)
    }, 220)
  }
  return (
    <div className="ob2-stack">
      <Card className="ob2-panel">
        <Card.Content className="ob2-form">
          {revealed ? (
            <div className={closing ? 'ob2-address-fields is-closing' : 'ob2-address-fields'}>
              <GlassField
                className="ob2-cep-field ob2-address-emphasis"
                label="CEP"
                icon={<Hash size={18} />}
                inputMode="numeric"
                value={payload.clinic.postalCode}
                placeholder="00000-000"
                required
                field="postalCode"
                error={fieldErrors.postalCode || cepError}
                onChange={(value) => changeClinic('postalCode', formatCep(value))}
                suffix={
                  <Button
                    className="ob2-cep"
                    variant="primary"
                    isDisabled={cepBusy}
                    onPress={() => {
                      lookedUpCep.current = ''
                      void lookupPostalCode()
                    }}
                  >
                    <span className="ob2-cep-long">
                      {cepBusy ? 'Procurando…' : 'Procurar endereço'}
                    </span>
                    <span className="ob2-cep-short">{cepBusy ? '…' : 'Procurar'}</span>
                  </Button>
                }
              />
              <div className="ob2-address-line">
                <GlassField
                  className="ob2-address-emphasis"
                  label="Endereço"
                  icon={<MapPin size={18} />}
                  value={payload.clinic.addressLine}
                  placeholder="Rua, avenida ou travessa"
                  required
                  field="addressLine"
                  error={fieldErrors.addressLine}
                  onChange={(value) => changeClinic('addressLine', value)}
                />
                <GlassField
                  className="ob2-address-emphasis ob2-address-number"
                  label="Número"
                  icon={<Hash size={18} />}
                  value={payload.clinic.addressNumber}
                  placeholder="Nº"
                  required
                  field="addressNumber"
                  error={fieldErrors.addressNumber}
                  onChange={(value) => changeClinic('addressNumber', value)}
                />
              </div>
              <div className="ob2-city-state">
                <GlassField
                  label="Bairro"
                  value={payload.clinic.addressDistrict}
                  placeholder="Bairro"
                  required
                  field="addressDistrict"
                  error={fieldErrors.addressDistrict}
                  onChange={(value) => changeClinic('addressDistrict', value)}
                />
                <GlassField
                  label="Cidade"
                  icon={<Building2 size={18} />}
                  value={payload.clinic.city}
                  placeholder="Cidade"
                  required
                  field="city"
                  error={fieldErrors.city}
                  onChange={(value) => changeClinic('city', value)}
                />
                <GlassField
                  className="ob2-address-state"
                  label="Estado"
                  value={payload.clinic.state}
                  maxLength={2}
                  placeholder="SP"
                  required
                  field="state"
                  error={fieldErrors.state}
                  onChange={(value) => changeClinic('state', value.toUpperCase())}
                />
              </div>
              <GlassField
                label="Observação do endereço (opcional)"
                icon={<Info size={18} />}
                value={payload.clinic.addressNote}
                placeholder="Sala, bloco ou ponto de referência"
                onChange={(value) => changeClinic('addressNote', value)}
              />
              {payload.clinic.addressLine.trim() ? (
                <Button className="ob2-quiet" variant="ghost" onPress={collapseAddress}>
                  Recolher endereço
                </Button>
              ) : null}
            </div>
          ) : (
            <Button className="ob2-address-summary" variant="ghost" onPress={() => setOpen(true)}>
              <Image
                className="ob2-address-art ob2-address-art-small"
                src="/brand/onboarding/studio-1.webp"
                alt=""
                width={1254}
                height={1254}
              />
              <span>{summary}</span>
              <small className="ob2-address-edit">
                <Pencil className="ob2-address-edit-icon" size={18} aria-hidden />
                <span>Editar</span>
              </small>
            </Button>
          )}
          <AddressMap
            line={payload.clinic.addressLine}
            number={payload.clinic.addressNumber}
            district={payload.clinic.addressDistrict}
            city={payload.clinic.city}
            state={payload.clinic.state}
            postalCode={payload.clinic.postalCode}
            logoUrl={payload.clinic.logoUrl ?? null}
            clinicName={payload.name}
          />
        </Card.Content>
      </Card>
      <StepEnd error={error} footer={footer} />
    </div>
  )
}

export { HoursStep } from './hours-editor'

function PaymentHelp({ inApp }: { inApp: boolean }) {
  const items = [
    {
      id: 'difference',
      title: 'Qual a diferença?',
      paragraphs: [
        'Receber fora do app evita o cadastro na Stripe. Você não precisa informar dados da clínica, documentos nem conta bancária por aqui. O pagamento continua combinado direto com a cliente, por Pix, maquininha ou link próprio.',
        'Pagamentos no app passam pela Stripe. O valor entra de forma automática, o check-in da cliente pode ser confirmado na clínica, e o sinal e suas regras de cancelamento passam a valer nesse atendimento.',
      ],
    },
    ...(inApp
      ? [
          {
            id: 'stripe',
            title: 'O que é a Stripe?',
            paragraphs: [
              'A Stripe é quem processa o pagamento da cliente e deposita na conta da clínica. O Luminix não guarda esse dinheiro.',
              'O acesso da Stripe é separado do Luminix. Mesmo com o mesmo e-mail, a senha pode ser outra.',
            ],
          },
          {
            id: 'register',
            title: 'Como cadastrar',
            paragraphs: [
              'No bloco abaixo, abra o cadastro e informe os dados da clínica, um documento e a conta bancária para o repasse. A conferência é feita pela Stripe.',
              'Nada é cobrado de verdade neste teste. Se preferir não passar por esse cadastro agora, volte e escolha receber fora do app.',
            ],
          },
        ]
      : []),
  ]
  return (
    <Accordion className="ob2-pay-help">
      {items.map((item) => (
        <Accordion.Item key={item.id} id={item.id}>
          <Accordion.Heading>
            <Accordion.Trigger>
              {item.title}
              <Accordion.Indicator />
            </Accordion.Trigger>
          </Accordion.Heading>
          <Accordion.Panel>
            <Accordion.Body>
              {item.paragraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </Accordion.Body>
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  )
}

export function PaymentsStep({
  clinicId,
  payload,
  setPayload,
  error,
  fieldErrors = {},
  footer,
  onReadyChange,
  onSettledChange,
  preview = false,
}: {
  clinicId: string
  payload: Payload
  setPayload: (value: Payload) => void
  error: string
  fieldErrors?: FieldErrors
  onReadyChange: (ready: boolean) => void
  onSettledChange: (settled: boolean) => void
  preview?: boolean
  footer: ReactNode
}) {
  const [phase, setPhase] = useState<ConnectPhase>('loading')
  const [packageHelp, setPackageHelp] = useState(false)
  const selectOutside = () => {
    onReadyChange(false)
    toast.info('Recebimento fora do app selecionado. Você pode continuar sem configurar a Stripe.')
    setPayload({
      ...payload,
      preferences: {
        ...payload.preferences,
        acceptInApp: false,
        packagePaymentMode: 'clinic_only',
      },
    })
  }
  const selectInApp = () => {
    setPhase('loading')
    setPayload({
      ...payload,
      preferences: { ...payload.preferences, acceptInApp: true },
    })
  }
  const payNote =
    payload.preferences.acceptInApp && phase !== 'loading' ? (
      <div className="ob2-pay-note">
        <p className="ob2-copy">
          {phase === 'ready'
            ? 'A Stripe liberou pagamentos e repasses neste teste. Pode continuar.'
            : phase === 'reviewing'
              ? 'Não falta nenhum dado seu. Neste teste, você já pode continuar.'
              : 'Para continuar com pagamentos no app, a Stripe precisa liberar a conta. Se preferir, escolha receber fora do app.'}
        </p>
        {phase === 'blocked' ? (
          <Button className="ob2-quiet ob2-pay-escape" variant="ghost" onPress={selectOutside}>
            Receber fora do app
          </Button>
        ) : null}
      </div>
    ) : null

  return (
    <div className="ob2-stack">
      <div className="ob2-grid ob2-grid-payments" data-field="payments">
        <ChoiceCard
          className="ob2-pay-choice"
          title="Receber fora do app"
          detail="Pix, maquininha ou link da própria clínica"
          icon={<CreditCard size={22} />}
          selected={!payload.preferences.acceptInApp}
          selection="single"
          onPress={selectOutside}
        />
        <ChoiceCard
          className="ob2-pay-choice"
          title="Pagamentos no app"
          detail="Cliente paga pelo app quando você ativar o recebimento"
          icon={<Banknote size={22} />}
          selected={payload.preferences.acceptInApp}
          selection="single"
          onPress={selectInApp}
        />
      </div>
      {fieldErrors.payments ? (
        <p className="ob2-field-error" role="alert">
          {fieldErrors.payments}
        </p>
      ) : null}
      {payload.preferences.acceptInApp ? null : (
        <p className="ob2-copy">
          Você combina o pagamento diretamente com a cliente, por Pix, maquininha ou link próprio.
        </p>
      )}
      <PaymentHelp inApp={payload.preferences.acceptInApp} />

      <div className="ob2-pay-rule" aria-hidden="true" />
      <Card className="ob2-panel">
        <Card.Content className="ob2-form">
          <Button variant="ghost" onPress={() => setPackageHelp(true)}>
            <Info size={18} />
            Entenda o pagamento dos pacotes
          </Button>
          <GlassSelect
            label="Como os pacotes de sessões serão pagos?"
            value={payload.preferences.packagePaymentMode}
            options={
              payload.preferences.acceptInApp
                ? [
                    { id: 'clinic_only', label: 'Diretamente com a clínica' },
                    { id: 'in_app', label: 'Pelo app' },
                    { id: 'both', label: 'A cliente pode escolher' },
                  ]
                : [{ id: 'clinic_only', label: 'Diretamente com a clínica' }]
            }
            onChange={(value) =>
              setPayload({
                ...payload,
                preferences: {
                  ...payload.preferences,
                  packagePaymentMode: value as Payload['preferences']['packagePaymentMode'],
                },
              })
            }
          />
          <p className="ob2-copy">
            Esta escolha define a forma de recebimento. Nenhum pacote é vendido ou cobrado agora.
          </p>
        </Card.Content>
      </Card>
      <div className="ob2-pay-rule" aria-hidden="true" />
      <DepositSettings payload={payload} setPayload={setPayload} fieldErrors={fieldErrors} />
      {payload.preferences.acceptInApp &&
        (preview ? (
          <Card className="ob2-panel">
            <Card.Content className="ob2-form">
              <strong>Cadastro Stripe</strong>
              <p className="ob2-copy">
                A conexão com a Stripe fica disponível no fluxo real de recebimentos.
              </p>
            </Card.Content>
          </Card>
        ) : (
          <ConnectPanel
            key={clinicId}
            onReadyChange={onReadyChange}
            onSettledChange={onSettledChange}
            onPhaseChange={setPhase}
            onChooseOutside={selectOutside}
          />
        ))}
      <div className="ob2-pay-rule" aria-hidden="true" />
      <BlurDialog
        isOpen={packageHelp}
        onOpenChange={setPackageHelp}
        title="Como os pacotes de sessões serão pagos?"
        size="md"
        footer={<Button onPress={() => setPackageHelp(false)}>Entendi</Button>}
      >
        <div className="ob2-form">
          <p>
            Pacote é uma compra que reúne várias sessões, como 10 sessões de depilação. Esta escolha
            define onde a cliente pagará pela compra do pacote.
          </p>
          <p>
            <strong>Diretamente com a clínica:</strong> vocês combinam Pix, maquininha ou link
            próprio. <strong>Pelo app:</strong> pagamento integrado à Stripe quando o checkout
            estiver disponível. <strong>A cliente pode escolher:</strong> oferece as duas formas.
          </p>
          <p>
            Isso não define parcelamento, pagamento por sessão ou sinal. Nenhum pacote é criado ou
            cobrado nesta etapa.
          </p>
        </div>
      </BlurDialog>
      <StepEnd
        error={error}
        footer={
          <>
            {payNote}
            {footer}
          </>
        }
      />
    </div>
  )
}
