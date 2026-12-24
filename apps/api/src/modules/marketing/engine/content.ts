import type { Brief } from './brief.js'
import { paletteOf } from './identity.js'
import type { Composition } from './compose.js'
import type { Content, Direction, Layout, Piece, TextItem } from './types.js'

/** Every word an integral piece must show, exactly. The same list is used to check it. */
export function pieceTexts(brief: Brief, direction: Direction): string[] {
  const { copy } = direction
  if (brief.request.beforeAfter && brief.request.exactHeadline)
    return [
      brief.request.exactHeadline,
      ...(direction.comparison?.labels ? ['Antes', 'Depois'] : []),
      ...(direction.comparison?.showCta ? [copy.cta || 'Saiba mais'] : []),
      ...(direction.comparison?.showBrand && !brief.media.logoKey ? [brief.business.name] : []),
    ]
  if (brief.request.message) return [copy.headline.join(' '), copy.subtitle].filter(Boolean)
  const { facts } = brief
  if (brief.request.minimal)
    return [copy.headline.join(' '), facts.date, copy.cta].filter((value): value is string =>
      Boolean(value),
    )
  if (brief.offers)
    return [
      copy.kicker,
      copy.headline.join(' '),
      ...brief.offers.flatMap((offer) => [offer.name, offer.detail, offer.oldPrice, offer.price]),
      facts.discount,
      facts.date,
      facts.conditions,
      facts.contact ? `${copy.cta} ${facts.contact}`.trim() : copy.cta,
      brief.media.logoKey ? '' : brief.business.name,
    ].filter((value): value is string => Boolean(value))
  return [
    ...(brief.request.beforeAfter ? ['Antes', 'Depois'] : []),
    copy.kicker,
    copy.headline.join(' '),
    copy.accent,
    copy.subtitle,
    facts.oldPrice,
    facts.price,
    facts.discount,
    facts.date,
    facts.contact ? `${copy.cta} ${facts.contact}`.trim() : '',
    // With a logo, the logo signs the piece; without one, the name does.
    brief.media.logoKey ? '' : brief.business.name,
  ].filter((value): value is string => Boolean(value))
}

/** The words of the piece: copy from the model, exact information from the facts. */
export function contentOf(brief: Brief, direction: Direction): Content {
  const { copy } = direction
  const { facts } = brief
  const content: Content = {
    kicker: copy.kicker,
    headline: copy.headline.join('\n'),
    accent: copy.accent,
    subtitle: copy.subtitle,
    cta: copy.cta,
    price: facts.price,
    oldPrice: facts.oldPrice,
    discount: facts.discount,
    date: facts.date,
    contact: facts.contact,
    brand: brief.business.name,
  }
  return Object.fromEntries(Object.entries(content).filter(([, value]) => value)) as Content
}

const item = (role: TextItem['role'], size: number, patch: Partial<TextItem> = {}): TextItem => ({
  role,
  size,
  color: 'white',
  style: 'solid',
  upper: false,
  backing: 'none',
  backingColor: 'primary',
  gap: 0.5,
  rotate: 0,
  layer: 'front',
  ...patch,
})

/** Whatever the art director forgot, exact information and the signature still go in. */
export function completeLayout(layout: Layout, content: Content, hasLogo: boolean): Layout {
  const next = structuredClone(layout)
  const stacks = next.stacks.slice(0, 3)
  if (!stacks.length)
    stacks.push({ x: 0.06, y: 0.94, w: 0.7, anchor: 'bottom', align: 'left', items: [] })
  const present = new Set(stacks.flatMap((stack) => stack.items.map((entry) => entry.role)))
  const main = [...stacks].sort((a, b) => b.items.length - a.items.length)[0]!
  const add = (entry: TextItem) => {
    main.items.push(entry)
    present.add(entry.role)
  }
  if (content.headline && !present.has('headline'))
    main.items.unshift(item('headline', 0.11, { gap: 0 }))
  if (content.price && !present.has('price'))
    add(item('price', 0.1, { backing: 'tag', backingColor: 'primary' }))
  if (content.oldPrice && !present.has('oldPrice')) add(item('oldPrice', 0.036))
  if (content.discount && !present.has('discount') && !content.price)
    add(item('discount', 0.09, { backing: 'block' }))
  if (content.date && !present.has('date'))
    add(item('date', 0.038, { backing: 'pill', backingColor: 'dark' }))
  if (content.contact && !present.has('contact')) add(item('contact', 0.028))
  if (!hasLogo && content.brand && !present.has('brand'))
    add(item('brand', 0.028, { upper: true, gap: 1.2 }))
  next.stacks = stacks
  next.shapes = next.shapes.slice(0, 5)
  next.logo.show = hasLogo
  return next
}

export function compositionOf(brief: Brief, direction: Direction, piece: Piece): Composition {
  const content = contentOf(brief, direction)
  const layout = completeLayout(piece.layout, content, Boolean(brief.media.logoKey))
  // Nothing is pasted over a piece drawn by the model: the logo goes to it as an input image.
  if (direction.mode === 'integral') layout.logo.show = false
  return {
    format: piece.format,
    typeset: direction.mode === 'hybrid',
    layout,
    palette: paletteOf(brief.identity),
    content,
  }
}
