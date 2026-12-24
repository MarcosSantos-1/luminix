import type { Brief } from './brief.js'
import { pieceTexts } from './content.js'
import { families } from './families.js'
import { paletteOf } from './identity.js'
import type { Reference } from './reference-schema.js'
import { formats, type Direction, type Piece } from './types.js'

/**
 * The image model refuses scenes that suggest a bare body (massage, drainage, hair removal...) and the
 * piece fails. Everyone is dressed or covered; if it is refused anyway the worker retries with a
 * stricter caution level (see `generate`).
 */
export const safeWardrobe =
  'Everyone in the scene is dressed or covered (robe, towel up to the shoulders, top, shirt, shorts, apron or lab coat). Never show a bare torso, back, abdomen, breasts or intimate areas, nor a person lying down without clothes or covering.'
const cautionClauses = [
  '',
  'IMPORTANT: keep the scene strictly family-friendly. Show fully clothed people (white robe or high-neck top), focus on the face, smiling, or on professional gloved hands working on a covered forearm or shoulder, plus products and the clinic ambience. No exposed skin beyond face, hands and forearms.',
  'IMPORTANT: no people at all. Show only the clinic ambience, treatment room, products, towels, flowers and equipment, beautifully lit.',
]

const avoid = [
  'neon glow or luminous borders',
  'floating light particles, sparkles or bokeh decoration',
  'glassmorphism or app-like cards',
  'generic purple-blue gradients',
  'plastic, over-smoothed or waxy skin',
  'malformed hands, extra fingers, deformed objects',
  'before-and-after or split-face comparisons',
  'watermarks, third-party brands or logos',
]

function zones(piece: Piece) {
  return piece.layout.stacks
    .map((stack) => {
      const across = stack.x + stack.w / 2
      const side =
        stack.w > 0.8
          ? 'full width'
          : across < 0.4
            ? 'left side'
            : across > 0.6
              ? 'right side'
              : 'center'
      const down =
        stack.anchor === 'bottom' || stack.y > 0.66
          ? 'bottom third'
          : stack.y < 0.34 && stack.anchor === 'top'
            ? 'top third'
            : 'middle'
      return `${down}, ${side} (about ${Math.round(stack.w * 100)}% of the width)`
    })
    .join('; ')
}

export function imagePrompt(options: {
  brief: Brief
  direction: Direction
  piece: Piece
  references: Reference[]
  /** A sibling image of the same campaign is attached as input. */
  hasSibling?: boolean
  fix?: string
  /** 0 normal; 1 stricter wardrobe and framing; 2 no people (after a safety refusal). */
  caution?: 0 | 1 | 2
}) {
  const { brief, direction, piece, references } = options
  const { facts } = brief
  const family = families[direction.family]
  const palette = paletteOf(brief.identity)
  const format = formats[piece.format]
  const style = references
    .map(
      (reference) =>
        `${reference.photography} Light: ${reference.depthLight} Shapes: ${reference.shapes}`,
    )
    .join(' / ')
  const shared = [
    `Concept: ${direction.concept.name} — ${direction.concept.idea}`,
    `Art direction: ${direction.artDirection.photography} ${direction.artDirection.lighting} ${direction.artDirection.textures}`,
    `Style family: ${family.label}. ${family.photography}`,
    style ? `Visual language to draw from (do not copy any layout): ${style}` : '',
    `Brand colors: main ${palette.primary}, secondary ${palette.secondary}, accent ${palette.accent}. Color use: ${direction.artDirection.colorUse}`,
    brief.identity.avoid.length ? `The business dislikes: ${brief.identity.avoid.join(', ')}.` : '',
    options.hasSibling
      ? 'The attached image is another piece of this same campaign: keep the same person or object, wardrobe, palette and lighting, but compose a NEW framing for this format.'
      : '',
    options.fix ? `Fix these problems from the previous attempt: ${options.fix}` : '',
    `Avoid: ${avoid.join('; ')}.`,
  ]

  if (brief.request.message)
    return [
      `Create a beautiful, finished social media artwork (${format.label}) that carries only a message in Brazilian Portuguese. It is NOT an advertisement.`,
      `Scene and design: ${piece.imageBrief}`,
      'Free color palette that suits the message. Elegant, expressive lettering, very readable, with depth and light.',
      'The scene fills the whole canvas edge to edge: no white border, frame, oval or vignette around it.',
      `Write EXACTLY these texts, each once, with these accents, punctuation and digits: ${pieceTexts(
        brief,
        direction,
      )
        .map((line) => `"${line}"`)
        .join(', ')}.`,
      brief.request.message === 'bible'
        ? 'The first text is the Bible verse, the hero of the piece. The second is its reference, much smaller, under it.'
        : 'The text is the hero of the piece.',
      'No other words at all: no heading such as "Mensagem do dia", no call to action, no button, no business offer, no price, no phone, no watermark.',
      brief.media.logoKey && options.caution !== 2
        ? 'The attached image is the logo of who shares the message: place it once, small and discreet, without its background box.'
        : 'No logo or brand name.',
      safeWardrobe,
      cautionClauses[options.caution ?? 0],
      `Keep all text inside a ${Math.round(format.safe.top * 100)}% top, ${Math.round(format.safe.bottom * 100)}% bottom and ${Math.round(format.safe.left * 100)}% side margin.`,
      options.fix ? `Fix these problems from the previous attempt: ${options.fix}` : '',
    ]
      .filter(Boolean)
      .join('\n')

  if (direction.mode === 'integral') {
    const art = direction.artDirection
    const looks = references
      .map(
        (reference) =>
          `${reference.styleSummary} Typography: ${reference.typography} Layers: ${reference.layering} Decoration: ${reference.decoration} Shapes: ${reference.shapes} Light and depth: ${reference.depthLight}`,
      )
      .join('\n- ')
    return [
      `Create a complete, finished, high-end social media advertisement (${format.label}) in Brazilian Portuguese, as an award-level graphic designer would.`,
      `Scene and design: ${piece.imageBrief}`,
      `Concept: ${direction.concept.name} — ${direction.concept.idea}`,
      `Typography: ${art.typography} Composition: ${art.composition} Geometry: ${art.geometry}`,
      `Photography and light: ${art.photography} ${art.lighting} Textures: ${art.textures} Color use: ${art.colorUse}`,
      `Style family: ${family.label}. Brand colors: main ${palette.primary}, secondary ${palette.secondary}, accent ${palette.accent}.`,
      looks ? `Design language to draw from (never copy a layout, brand or text):\n- ${looks}` : '',
      safeWardrobe,
      cautionClauses[options.caution ?? 0],
      'Make it vivid and designed: expressive styled lettering with hierarchy, strong contrast, depth, light, shadows and layered elements that integrate type and photography. Not a plain photo with captions.',
      `Write EXACTLY these texts, each once, with these accents, spelling and digits: ${pieceTexts(
        brief,
        direction,
      )
        .map((line) => `"${line}"`)
        .join(', ')}.`,
      facts.oldPrice
        ? `"${facts.oldPrice}" is the previous price: smaller and struck through.`
        : '',
      brief.offers
        ? `This is a PROMOTION FLYER: the offers are the hero. List every service as its own clear block or row, keeping each name with its own values:\n${brief.offers
            .map((offer) =>
              [offer.name, offer.detail, offer.oldPrice, offer.price]
                .filter(Boolean)
                .map((value) => `"${value}"`)
                .join(' | '),
            )
            .join(
              '\n',
            )}\nNew prices very large and bold; previous prices ("de R$ …") small and struck through. Photography and decoration take at most a third of the piece and never compete with the price list.`
        : '',
      brief.media.logoKey && !brief.request.minimal
        ? `The business name is "${brief.business.name}".`
        : '',
      'No other words, numbers, prices, phone numbers, logos or watermarks anywhere, except the business name in the signature.',
      brief.request.minimal
        ? 'Clean and airy: no logo, no business name, no brand mark, no badge, tag, ribbon or label (never "Agenda aberta") and no extra words. Only the texts above, even if the scene description mentions others.'
        : brief.media.logoKey
          ? 'One attached image is the business logo: sign the piece with it once, small, faithful to its shape and colors, without its white or solid background box, integrated into the design and never over any text. If the logo is only a symbol without the name, write the business name beside it, exactly as given. Do not invent another logo or brand mark.'
          : 'Do not invent a logo or brand mark: sign only with the business name as text.',
      'Every letter of every word stays fully visible: people, petals and shapes never cover text, and text never overlaps other text.',
      brief.request.showQr
        ? 'Leave the bottom right corner free of text and faces for a QR code.'
        : '',
      `Keep all text inside a ${Math.round(format.safe.top * 100)}% top, ${Math.round(format.safe.bottom * 100)}% bottom and ${Math.round(format.safe.left * 100)}% side margin.`,
      options.hasSibling
        ? 'One attached image is another finished piece of this campaign: keep the same person, lettering style, palette and graphic elements, recomposed for this format.'
        : '',
      brief.media.photoKey
        ? "One attached image is the business's own photo: use it as the photography of the piece, keeping people and places faithful."
        : '',
      brief.identity.avoid.length
        ? `The business dislikes: ${brief.identity.avoid.join(', ')}.`
        : '',
      options.fix ? `Fix these problems from the previous attempt: ${options.fix}` : '',
      brief.request.beforeAfter
        ? 'Two attached images are real photos of a client who agreed to share them: the first photo of a person is BEFORE and the next one is AFTER. Show both as the heroes of the piece, side by side (stacked in vertical formats), the same size and crop, labeled "Antes" and "Depois". Keep both photos faithful: never retouch, smooth, reshape or improve the person, skin, body or result, and never swap them.'
        : 'Realistic skin and anatomy, no deformed hands or objects, no before-and-after comparison.',
    ]
      .filter(Boolean)
      .join('\n')
  }

  const treatment = {
    full: 'A full-bleed commercial photograph that fills the whole frame.',
    framed:
      'A commercial photograph with a centered subject; it will be cropped into a shaped frame.',
    cutout:
      'An isolated studio photograph of the subject only, on a fully transparent background, clean edges, no backdrop, no shadow plane. The subject is centered, large (at least 85% of the frame height), cropped only by the bottom edge, never by the left, right or top edges.',
  }[piece.layout.photo.treatment]
  return [
    `${treatment} For an advertising piece (${format.label}).`,
    'Realistic photography, natural skin texture with pores, correct anatomy, believable lens and light.',
    'ABSOLUTELY NO text, letters, numbers, logos, frames, graphic elements or watermarks: typography is added later.',
    `Scene: ${piece.imageBrief}`,
    safeWardrobe,
    cautionClauses[options.caution ?? 0],
    piece.layout.photo.treatment === 'full'
      ? `Keep these regions calm, simple and even in tone, without faces or important objects: ${zones(piece)}.`
      : 'The subject is large, centered and fills most of the frame (close or medium-close). Do NOT leave empty space for text, even if the scene description asks: the text goes outside this photograph.',
    ...shared,
  ]
    .filter(Boolean)
    .join('\n')
}
