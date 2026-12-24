import type { Brief } from './brief.js'
import type { ComposeChecks } from './compose.js'
import { pieceTexts } from './content.js'
import type { StructuredRequest } from './openai.js'
import { list, num, object, oneOf, parse, text } from './schemas.js'
import type { Content, Direction, Format } from './types.js'

const score = num(1, 5, 'Nota de 1 (péssimo) a 5 (excelente); uma boa peça recebe 4 ou 5')

export const reviewSchema = object({
  scores: object({
    briefing: score,
    identity: score,
    legibility: score,
    composition: score,
    realism: score,
    originality: score,
  }),
  textSeen: list(text(), 'Cada texto visível na peça, como está escrito'),
  spellingErrors: list(text()),
  anatomyIssues: list(text()),
  genericAiSigns: list(text()),
  crops: list(text(), 'Cortes indevidos de texto, rosto ou produto'),
  problem: oneOf(['none', 'image', 'layout']),
  verdict: oneOf(['approve', 'retry', 'attention']),
  notes: text('Uma ou duas frases para a dona, em português'),
  fix: text('Em inglês: o que pedir de diferente ao gerar a imagem de novo'),
})

export type Review = {
  scores: Record<
    'briefing' | 'identity' | 'legibility' | 'composition' | 'realism' | 'originality',
    number
  >
  textSeen: string[]
  spellingErrors: string[]
  anatomyIssues: string[]
  genericAiSigns: string[]
  crops: string[]
  problem: 'none' | 'image' | 'layout'
  verdict: 'approve' | 'retry' | 'attention'
  notes: string
  fix: string
}

export function reviewRequest(options: {
  model: string
  brief: Brief
  direction: Direction
  format: Format
  content: Content
  image: Buffer
}): StructuredRequest {
  const expected =
    options.direction.mode === 'integral'
      ? pieceTexts(options.brief, options.direction)
      : Object.values(options.content)
  return {
    model: options.model,
    instructions: `Você é um diretor de arte exigente fazendo o controle de qualidade de uma peça publicitária.
Dê notas de 1 (péssimo) a 5 (excelente) em cada critério. Aponte só o que realmente vê. Compare os textos visíveis com os textos esperados, letra por letra e com acentos.
Caixa alta e quebras de linha não são erro. Preço riscado e centavos menores são intencionais.
"retry" apenas para defeito sério: ortografia errada, texto ilegível ou cortado, anatomia ou objeto deformado, informação inventada, rosto coberto por texto, logo dentro de uma caixa branca que destoa do fundo.
"attention" quando está usável mas fraco: sujeito pequeno demais, grandes áreas mortas sem intenção, formas cortando texto, recorte com borda reta no meio da peça. problem="image" se a foto/arte gerada é o defeito; "layout" se é a posição dos textos.${
      options.brief.request.message
        ? '\nA peça é só uma mensagem: não ter título, chamada, preço, contato ou as cores do espaço é o correto. Qualquer chamada comercial ou texto além dos esperados é defeito (retry).'
        : ''
    }${
      options.brief.request.beforeAfter
        ? '\nAntes e depois está autorizado neste pedido: nunca aponte a comparação como problema. As duas fotografias são originais da cliente: avalie só o design em volta, não a anatomia, a tatuagem, o fundo ou o enquadramento delas.'
        : ''
    }`,
    content: [
      {
        type: 'input_text',
        text: JSON.stringify({
          formato: options.format,
          conceito: options.direction.concept,
          direcaoDeArte: options.direction.artDirection,
          textosEsperados: expected.filter(Boolean),
          // The signature (logo or name) may always appear.
          marcaPermitida: options.brief.business.name,
          fatos: options.brief.facts,
          ofertas: options.brief.offers ?? null,
          identidade: options.brief.identity,
        }),
      },
      {
        type: 'input_image',
        image_url: `data:image/webp;base64,${options.image.toString('base64')}`,
        detail: 'high',
      },
    ],
    schemaName: 'review',
    schema: reviewSchema,
    maxOutputTokens: 2500,
    effort: 'low',
  }
}

export function readReview(data: unknown): Review {
  return parse<Review>(reviewSchema, data)
}

export type QualityResult = {
  status: 'ready' | 'attention'
  retry: boolean
  review: Review | null
  checks: ComposeChecks
  issues: string[]
}

/** Code checks plus the visual review decide the outcome. The caller caps the retries. */
export function judge(
  checks: ComposeChecks,
  review: Review | null,
  integral = false,
): QualityResult {
  const issues: string[] = []
  if (checks.overlap) issues.push('Textos se sobrepõem.')
  if (checks.smallText) issues.push('Há texto pequeno demais.')
  if (checks.contrast.some((item) => item.ratio < 3)) issues.push('Há texto com pouco contraste.')
  let retry = false
  if (review) {
    if (review.spellingErrors.length)
      issues.push(`Ortografia: ${review.spellingErrors.slice(0, 3).join('; ')}`)
    if (review.anatomyIssues.length)
      issues.push(`Imagem: ${review.anatomyIssues.slice(0, 3).join('; ')}`)
    if (review.crops.length) issues.push(`Cortes: ${review.crops.slice(0, 2).join('; ')}`)
    const low = Object.values(review.scores).some((value) => value < 3)
    // When the model drew the words, a spelling or layout defect also means drawing again.
    retry = integral
      ? review.verdict === 'retry' || review.spellingErrors.length > 0
      : review.verdict === 'retry' && review.problem === 'image'
    if (review.verdict !== 'approve' || low) issues.push(review.notes)
  } else issues.push('A revisão visual não pôde ser feita.')
  return {
    status: issues.length ? 'attention' : 'ready',
    retry,
    review,
    checks,
    issues,
  }
}
