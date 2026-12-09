'use client'

import { Check } from 'lucide-react'
import { useState } from 'react'
import { SearchInput } from '@/components/ui/fields'
import { money } from './format'

type Item = { id: string; name: string; category?: string; priceCents?: number; priceType?: string }

const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR')

/**
 * Choosing a service in a long list: search (accents don't matter) and the services grouped by
 * category, all visible without opening a dropdown.
 */
export function ServicePicker({
  label,
  services,
  value,
  onChange,
  none,
}: {
  label: string
  services: Item[]
  value: string
  onChange: (id: string) => void
  /** Text of the "no specific service" choice, when it is optional. */
  none?: string
}) {
  const [query, setQuery] = useState('')
  const needle = fold(query.trim())
  const found = services.filter(
    (item) => !needle || fold(`${item.name} ${item.category ?? ''}`).includes(needle),
  )
  const groups = [...new Set(found.map((item) => item.category || 'Serviços'))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  )
  const option = (id: string, name: string, detail?: string) => (
    <button
      key={id || 'none'}
      type="button"
      role="radio"
      aria-checked={value === id}
      onClick={() => onChange(id)}
    >
      <span>{name}</span>
      {detail ? <small>{detail}</small> : null}
      {value === id ? <Check size={16} aria-hidden /> : null}
    </button>
  )
  return (
    <div className="mk-form mk-services">
      <span className="mk-label">{label}</span>
      <SearchInput
        ariaLabel="Buscar serviço"
        placeholder="Buscar serviço ou categoria"
        value={query}
        onChange={setQuery}
      />
      <div className="mk-services-list lx-scroll" role="radiogroup" aria-label={label}>
        {none && !needle ? option('', none) : null}
        {groups.map((group) => (
          <div key={group} role="presentation">
            <h4>{group}</h4>
            {found
              .filter((item) => (item.category || 'Serviços') === group)
              .map((item) =>
                option(
                  item.id,
                  item.name,
                  item.priceCents && item.priceType !== 'quote'
                    ? money(item.priceCents)
                    : undefined,
                ),
              )}
          </div>
        ))}
        {!found.length ? <p className="mk-muted">Nenhum serviço com “{query.trim()}”.</p> : null}
      </div>
    </div>
  )
}
