'use client'

import { Check, House, LoaderCircle, MapPin, Search } from 'lucide-react'
import { forwardRef, useEffect, useRef, useState } from 'react'
import { searchAddress, type AddressMatch } from '../../lib/client-app/store'

export type HomePlace = { match: AddressMatch; complement: string }

/** What goes to the space: the address found plus the complement (apto, bloco, referência). */
export function placeText(place: HomePlace) {
  const complement = place.complement.trim()
  return (complement ? `${place.match.label} · ${complement}` : place.match.label).slice(0, 240)
}

/**
 * "Onde vamos te atender?" (0098): the client searches her address on Google, picks one and
 * sees it on a small map. The pick carries the map point, used by the space for distance.
 */
export const AddressSearch = forwardRef<
  HTMLInputElement,
  {
    value: HomePlace | null
    onChange: (value: HomePlace | null) => void
    /** Shown after "Continuar" without an address. */
    error?: string
  }
>(function AddressSearch({ value, onChange, error }, ref) {
  const [query, setQuery] = useState(value?.match.label ?? '')
  const [results, setResults] = useState<AddressMatch[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const last = useRef('')

  useEffect(() => {
    const text = query.trim()
    if (value && text === value.match.label) return
    if (text.length < 6) {
      setResults(null)
      return
    }
    const timer = window.setTimeout(async () => {
      last.current = text
      setLoading(true)
      const found = await searchAddress(text)
      if (last.current !== text) return
      setLoading(false)
      setFailed(found === null)
      setResults(found ?? [])
    }, 450)
    return () => window.clearTimeout(timer)
  }, [query, value])

  const point = value?.match
  const map = point
    ? `https://maps.google.com/maps?q=${point.lat},${point.lng}&z=16&hl=pt-BR&output=embed`
    : null

  return (
    <section className="ca-home-place ca-form" data-error={error ? true : undefined}>
      <header>
        <span className="ca-home-place-icon" aria-hidden>
          <House size={20} />
        </span>
        <div>
          <strong>Onde vamos te atender?</strong>
          <small>Busque seu endereço e escolha na lista para conferir no mapa.</small>
        </div>
      </header>
      <label className="ca-field ca-home-search">
        <Search size={18} aria-hidden />
        <input
          ref={ref}
          value={query}
          maxLength={200}
          autoComplete="street-address"
          aria-label="Buscar endereço"
          aria-invalid={error ? true : undefined}
          placeholder="Rua e número, bairro, cidade"
          onChange={(event) => {
            setQuery(event.target.value)
            if (value) onChange(null)
          }}
        />
        {loading ? <LoaderCircle size={18} className="ca-spin" aria-hidden /> : null}
      </label>
      {!value && results?.length ? (
        <ul className="ca-home-results" role="listbox" aria-label="Endereços encontrados">
          {results.map((item) => (
            <li key={`${item.lat},${item.lng},${item.label}`}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => {
                  setQuery(item.label)
                  setResults(null)
                  onChange({ match: item, complement: '' })
                }}
              >
                <MapPin size={16} aria-hidden />
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!value && results && !results.length && !loading ? (
        <p className="ca-home-hint">
          {failed
            ? 'A busca de endereço está fora do ar agora. Tente de novo em instantes.'
            : 'Nenhum endereço encontrado. Confira o número e a cidade.'}
        </p>
      ) : null}
      {value && map ? (
        <>
          <p className="ca-home-picked">
            <Check size={16} aria-hidden /> {value.match.label}
          </p>
          <iframe
            className="ca-home-map"
            title="Mapa do endereço escolhido"
            src={map}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
          <label className="ca-field">
            <House size={18} aria-hidden />
            <input
              value={value.complement}
              maxLength={80}
              aria-label="Complemento"
              placeholder="Complemento: apto, bloco, ponto de referência (opcional)"
              onChange={(event) => onChange({ ...value, complement: event.target.value })}
            />
          </label>
        </>
      ) : null}
      {error ? (
        <p className="ca-home-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
})
