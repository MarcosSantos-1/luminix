'use client'

import { Check, ImagePlus, Plus, X } from 'lucide-react'
import { useId, useState } from 'react'

/**
 * Peças pequenas do Marketing, usadas em Criativos e em Marca e IA:
 * - TagInput: lista curta de palavras/hashtags (Enter, vírgula ou o botão + adicionam).
 * - VariablesEditor: detalhes livres nome → valor (a "memória" que a IA usa para criar).
 * - PhotoDrop: escolher uma imagem (o seletor de arquivo do aparelho fica atrás do cartão).
 */
export function TagInput({
  label,
  hint,
  value,
  onChange,
  placeholder,
  max = 30,
  prefix,
  disabled,
}: {
  label: string
  hint?: string
  value: string[]
  onChange: (value: string[]) => void
  placeholder?: string
  max?: number
  /** Ex.: '#' para hashtags — é colocado sozinho se faltar. */
  prefix?: string
  disabled?: boolean
}) {
  const id = useId()
  const [draft, setDraft] = useState('')
  function add(raw: string) {
    const items = raw
      .split(',')
      .map((item) => item.trim().replace(/\s+/g, prefix ? '' : ' '))
      .filter(Boolean)
      .map((item) => (prefix && !item.startsWith(prefix) ? `${prefix}${item}` : item).slice(0, 60))
    const next = [...value]
    for (const item of items)
      if (!next.some((current) => current.toLowerCase() === item.toLowerCase())) next.push(item)
    onChange(next.slice(0, max))
    setDraft('')
  }
  return (
    <div className="mk-tags">
      <label htmlFor={id} className="mk-label">
        {label}
      </label>
      {hint ? <small className="mk-hint">{hint}</small> : null}
      <div className="mk-tags-box">
        {value.map((item) => (
          <span key={item} className="mk-tag">
            {item}
            {disabled ? null : (
              <button
                type="button"
                aria-label={`Tirar ${item}`}
                onClick={() => onChange(value.filter((current) => current !== item))}
              >
                <X size={13} aria-hidden />
              </button>
            )}
          </span>
        ))}
        {disabled || value.length >= max ? null : (
          <span className="mk-tags-entry">
            <input
              id={id}
              value={draft}
              placeholder={value.length ? 'Adicionar…' : placeholder}
              enterKeyHint="done"
              onChange={(event) => {
                const next = event.target.value
                if (next.includes(',')) add(next)
                else setDraft(next)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  if (draft.trim()) add(draft)
                } else if (event.key === 'Backspace' && !draft && value.length)
                  onChange(value.slice(0, -1))
              }}
              onBlur={() => draft.trim() && add(draft)}
            />
            {draft.trim() ? (
              <button type="button" aria-label="Adicionar" onClick={() => add(draft)}>
                <Plus size={15} aria-hidden />
              </button>
            ) : null}
          </span>
        )}
      </div>
    </div>
  )
}

export function VariablesEditor({
  value,
  onChange,
  disabled,
  max = 40,
}: {
  value: Record<string, string>
  onChange: (value: Record<string, string>) => void
  disabled?: boolean
  max?: number
}) {
  // Rows are kept as a list so a key can be typed letter by letter without reordering.
  const [rows, setRows] = useState(() =>
    Object.entries(value).map(([key, text]) => ({ id: crypto.randomUUID(), key, text })),
  )
  function commit(next: typeof rows) {
    setRows(next)
    const entries = next
      .filter((row) => row.key.trim())
      .map((row) => [row.key.trim().slice(0, 40), row.text.slice(0, 500)] as const)
    onChange(Object.fromEntries(entries))
  }
  return (
    <div className="mk-vars">
      {rows.length ? (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              <input
                aria-label="Nome do detalhe"
                placeholder="O quê (ex.: paleta)"
                maxLength={40}
                value={row.key}
                disabled={disabled}
                onChange={(event) =>
                  commit(
                    rows.map((item) =>
                      item.id === row.id ? { ...item, key: event.target.value } : item,
                    ),
                  )
                }
              />
              <input
                aria-label={`Valor de ${row.key || 'detalhe'}`}
                placeholder="Como (ex.: rosa e dourado)"
                maxLength={500}
                value={row.text}
                disabled={disabled}
                onChange={(event) =>
                  commit(
                    rows.map((item) =>
                      item.id === row.id ? { ...item, text: event.target.value } : item,
                    ),
                  )
                }
              />
              {disabled ? null : (
                <button
                  type="button"
                  aria-label={`Tirar ${row.key || 'detalhe'}`}
                  onClick={() => commit(rows.filter((item) => item.id !== row.id))}
                >
                  <X size={15} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="settings-muted">Nada anotado ainda.</p>
      )}
      {disabled || rows.length >= max ? null : (
        <button
          type="button"
          className="mk-vars-add"
          onClick={() => setRows([...rows, { id: crypto.randomUUID(), key: '', text: '' }])}
        >
          <Plus size={15} aria-hidden /> Adicionar detalhe
        </button>
      )}
    </div>
  )
}

export function PhotoDrop({
  label,
  file,
  onChange,
}: {
  label: string
  file?: File
  onChange: (file: File | undefined) => void
}) {
  return (
    <label className="mk-drop" data-filled={file ? true : undefined}>
      <input
        type="file"
        className="mk-sr"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => onChange(event.target.files?.[0])}
      />
      <span aria-hidden>{file ? <Check size={18} /> : <ImagePlus size={18} />}</span>
      <strong>{label}</strong>
      <small>{file ? file.name : 'Toque para escolher (JPG, PNG ou WebP)'}</small>
    </label>
  )
}
