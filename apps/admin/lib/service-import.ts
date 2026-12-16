/** Turns what the AI read from the price list into changes to the agenda (pure). */
export type FoundService = {
  name: string
  category: string
  price: number | null
  priceFrom: boolean
  durationMinutes: number | null
  match: string | null
  /** Short text written by the AI; used only on new treatments. */
  description?: string
}

type ImportedService = {
  name: string
  category: string
  priceCents: number
  priceType: 'fixed' | 'from' | 'quote'
  durationMinutes: number
  evaluation?: boolean
}

export type ImportRow = {
  key: string
  /** `same`: already on the agenda and the list brings nothing different. */
  kind: 'update' | 'add' | 'same'
  name: string
  category: string
  /** Catalog entry the new service comes from; null for the space's own treatment. */
  catalogName: string | null
  priceCents: number | null
  durationMinutes: number | null
  description?: string
}

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export function planImport(
  found: FoundService[],
  services: ImportedService[],
  catalogNames: string[],
): ImportRow[] {
  const current = new Map(services.map((service) => [fold(service.name), service]))
  const catalog = new Map(catalogNames.map((name) => [fold(name), name]))
  const rows = new Map<string, ImportRow>()
  for (const item of found) {
    const written = item.name.replace(/\s+/g, ' ').trim().slice(0, 160)
    if (!written) continue
    const keys = [item.match, written].filter((value): value is string => Boolean(value)).map(fold)
    const existing = keys.map((key) => current.get(key)).find(Boolean)
    if (existing?.evaluation) continue
    const catalogName = existing
      ? null
      : (keys.map((key) => catalog.get(key)).find(Boolean) ?? null)
    const name = existing?.name ?? catalogName ?? written
    const key = fold(name)
    // The same treatment written twice: the first line wins.
    if (rows.has(key)) continue
    const price = item.price
    const priceCents =
      typeof price === 'number' && price > 0 && price < 1_000_000 ? Math.round(price * 100) : null
    const durationMinutes =
      typeof item.durationMinutes === 'number' && item.durationMinutes > 0
        ? Math.min(300, Math.max(5, Math.round(item.durationMinutes)))
        : null
    const changes =
      (priceCents !== null && priceCents !== existing?.priceCents) ||
      (durationMinutes !== null && durationMinutes !== existing?.durationMinutes)
    rows.set(key, {
      key,
      kind: !existing ? 'add' : changes ? 'update' : 'same',
      name,
      category: existing?.category ?? item.category,
      catalogName,
      priceCents,
      durationMinutes,
      description: (item.description ?? '').trim().slice(0, 300),
    })
  }
  return [...rows.values()]
}

/** Applies the confirmed rows; only what the list says replaces the current price and time. */
export function applyImport<T extends ImportedService>(
  rows: ImportRow[],
  services: T[],
  create: (row: ImportRow) => T,
  limit = 80,
): T[] {
  const updates = new Map(rows.filter((row) => row.kind === 'update').map((row) => [row.key, row]))
  const read = (row: ImportRow) => ({
    ...(row.priceCents === null ? {} : { priceCents: row.priceCents, priceType: 'fixed' as const }),
    ...(row.durationMinutes === null ? {} : { durationMinutes: row.durationMinutes }),
  })
  const next = services.map((service) => {
    const row = updates.get(fold(service.name))
    return row ? { ...service, ...read(row) } : service
  })
  for (const row of rows) {
    if (row.kind !== 'add' || next.length >= limit) continue
    next.push({ ...create(row), ...read(row) })
  }
  return next
}
