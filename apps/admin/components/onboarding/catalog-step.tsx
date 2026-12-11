import { Button } from '@heroui/react'
import { Check, ChevronLeft, ListChecks, Plus, Scissors, Search, X } from 'lucide-react'
import Image from 'next/image'
import { useState, type ReactNode } from 'react'
import {
  categories,
  catalogItemIsSensitive,
  categoryArtSrc,
  formatDuration,
  formatMoney,
  serviceFromCatalog,
  servicesInCategory,
  type Payload,
} from './model'
import { ServiceImport } from './service-import'
import { BlurDialog, GlassField, StepEnd, type FieldErrors } from './ui'
import './catalog-step.css'

type Item = Parameters<typeof serviceFromCatalog>[0]
const maxServices = 80

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

function ServiceRow({
  item,
  selected,
  disabled,
  onPress,
}: {
  item: Item
  selected: boolean
  disabled: boolean
  onPress: () => void
}) {
  return (
    <button
      type="button"
      className="ob2-row"
      aria-pressed={selected}
      disabled={disabled && !selected}
      onClick={onPress}
    >
      <span className="ob2-row-mark" aria-hidden>
        {selected ? <Check size={15} strokeWidth={3} /> : <Plus size={15} />}
      </span>
      <span className="ob2-row-copy">
        <strong>
          {item.nome}
          {catalogItemIsSensitive(item) ? <em>Íntimo</em> : null}
        </strong>
        <small>
          {formatDuration(item.duracao_minutos)}
          {item.preco_sugerido_brl
            ? ` · ${formatMoney(Math.round(item.preco_sugerido_brl * 100))}`
            : ''}
        </small>
      </span>
    </button>
  )
}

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
  // `area` stays set while the dialog closes, so its content does not blink away.
  const [area, setArea] = useState('')
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [areaQuery, setAreaQuery] = useState('')
  const selected = new Set(payload.services.map((service) => service.name))
  const full = payload.services.length >= maxServices
  const total = payload.services.length

  function setServices(services: Payload['services']) {
    setPayload({
      ...payload,
      occupations: [...new Set(services.map((service) => service.category))].slice(0, 20),
      services,
    })
  }

  function toggle(item: Item) {
    if (selected.has(item.nome))
      setServices(payload.services.filter((service) => service.name !== item.nome))
    else if (!full)
      setServices([...payload.services, serviceFromCatalog(item, payload.clinic.defaultAudience)])
  }

  function addCustom() {
    const name = areaQuery.trim()
    if (!name || !area || full) return
    if (!selected.has(name))
      setServices([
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
      ])
    setAreaQuery('')
  }

  function openArea(category: string) {
    setArea(category)
    setAreaQuery('')
    setOpen(true)
  }

  const row = (item: Item) => (
    <ServiceRow
      key={item.nome}
      item={item}
      selected={selected.has(item.nome)}
      disabled={full}
      onPress={() => toggle(item)}
    />
  )

  const term = fold(query)
  const matches = term
    ? categories
        .map((category) => ({
          category,
          items: servicesInCategory(category).filter((item) => fold(item.nome).includes(term)),
        }))
        .filter((group) => group.items.length)
    : []

  const areaItems = area ? servicesInCategory(area) : []
  const own = payload.services.filter(
    (service) => service.category === area && !areaItems.some((item) => item.nome === service.name),
  )
  const visible = areaItems.filter((item) => fold(item.nome).includes(fold(areaQuery)))
  const typed = areaQuery.trim()
  // Offered while what she typed is not exactly a service she already sees.
  const canCreate =
    typed !== '' &&
    ![...areaItems.map((item) => item.nome), ...selected].some((name) => fold(name) === fold(typed))
  const unmarked = visible.filter((item) => !selected.has(item.nome))
  const inArea = payload.services.filter((service) => service.category === area).length

  return (
    <div className="ob2-catalog2" data-field="services">
      <GlassField
        label="Buscar serviço"
        className="ob2-neon"
        icon={<Search size={18} />}
        value={query}
        placeholder="Ex.: escova, massagem"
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
      {fieldErrors.services ? (
        <p className="ob2-field-error" role="alert">
          {fieldErrors.services}
        </p>
      ) : null}
      {term ? (
        matches.length ? (
          matches.map((group) => (
            <section className="ob2-results" key={group.category}>
              <h2>{group.category}</h2>
              <div className="ob2-rows">{group.items.map(row)}</div>
            </section>
          ))
        ) : (
          <p className="ob2-copy">Nada com esse nome. Abra uma área para criar o seu.</p>
        )
      ) : (
        <>
          <div className="ob2-tiles">
            {categories.map((category) => {
              const art = categoryArtSrc(category)
              const count = payload.services.filter(
                (service) => service.category === category,
              ).length
              return (
                <button
                  key={category}
                  type="button"
                  className={count ? 'ob2-tile is-selected' : 'ob2-tile'}
                  aria-haspopup="dialog"
                  aria-label={count ? `${category}, ${count} marcados` : category}
                  onClick={() => openArea(category)}
                >
                  {art ? (
                    <Image src={art} alt="" width={512} height={512} />
                  ) : (
                    <Scissors size={40} aria-hidden />
                  )}
                  <span>{category}</span>
                  {count ? <b aria-hidden>{count}</b> : null}
                </button>
              )
            })}
          </div>
        </>
      )}
      <ServiceImport payload={payload} setPayload={setPayload} />
      <p className="ob2-catalog-note">
        {total === 0
          ? 'Marque pelo menos um serviço.'
          : `${total} ${total === 1 ? 'serviço marcado' : 'serviços marcados'}`}
      </p>
      <StepEnd error={error} footer={footer} />

      <BlurDialog
        isOpen={open}
        onOpenChange={setOpen}
        className="ob2-area"
        title={area}
        footer={
          <Button className="ob2-area-done" fullWidth onPress={() => setOpen(false)}>
            {inArea ? <Check size={18} /> : <ChevronLeft size={18} />}
            {inArea ? `Pronto · ${inArea} marcado${inArea === 1 ? '' : 's'}` : 'Voltar às áreas'}
          </Button>
        }
      >
        <form
          className="ob2-area-tools"
          onSubmit={(event) => {
            event.preventDefault()
            if (canCreate) addCustom()
          }}
        >
          <label className="ob2-area-input">
            <Search size={16} aria-hidden />
            <input
              type="search"
              maxLength={80}
              enterKeyHint="done"
              value={areaQuery}
              placeholder="Buscar ou criar"
              aria-label="Buscar ou criar um serviço"
              onChange={(event) => setAreaQuery(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="ob2-area-all"
            disabled={!unmarked.length || full}
            onClick={() =>
              setServices([
                ...payload.services,
                ...unmarked
                  .slice(0, maxServices - total)
                  .map((item) => serviceFromCatalog(item, payload.clinic.defaultAudience)),
              ])
            }
          >
            <ListChecks size={16} aria-hidden /> Todos
          </button>
        </form>
        {canCreate ? (
          <button
            type="button"
            className="ob2-row ob2-row-create"
            disabled={full}
            onClick={addCustom}
          >
            <span className="ob2-row-mark" aria-hidden>
              <Plus size={15} />
            </span>
            <span className="ob2-row-copy">
              <strong>Criar “{typed}”</strong>
              <small>Novo serviço em {area}</small>
            </span>
          </button>
        ) : null}
        <div className="ob2-rows">
          {visible.map(row)}
          {own
            .filter((service) => fold(service.name).includes(fold(areaQuery)))
            .map((service) => (
              <button
                key={service.id}
                type="button"
                className="ob2-row"
                aria-pressed
                onClick={() =>
                  setServices(payload.services.filter((current) => current.id !== service.id))
                }
              >
                <span className="ob2-row-mark" aria-hidden>
                  <Check size={15} strokeWidth={3} />
                </span>
                <span className="ob2-row-copy">
                  <strong>{service.name}</strong>
                  <small>Criado por você</small>
                </span>
              </button>
            ))}
        </div>
      </BlurDialog>
    </div>
  )
}
