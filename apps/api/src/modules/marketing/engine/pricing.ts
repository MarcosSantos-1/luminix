/**
 * Preços oficiais em US$ por milhão de tokens (developers.openai.com/api/docs/pricing,
 * conferidos em 2026-12-05). O custo gravado é calculado a partir do `usage` de cada resposta.
 */
type Price = { input: number; cachedInput: number; output: number; imageInput?: number }

const imagePrice: Price = { input: 5, cachedInput: 1.25, output: 30, imageInput: 8 }

const prices: Record<string, Price> = {
  'gpt-image-2.6-sunburst': imagePrice,
  'gpt-image-2.6-flare': imagePrice,
  'gpt-image-2.5-sunburst': imagePrice,
  'gpt-image-2.5-flare': imagePrice,
  'gpt-6-luna': { input: 0.1, cachedInput: 0.01, output: 0.5 },
  'gpt-6.1-terra': { input: 1, cachedInput: 0.05, output: 5 },
  'gpt-6.1-sol': { input: 2, cachedInput: 0.1, output: 10 },
  'gpt-6.2-sol': { input: 2, cachedInput: 0.1, output: 10 },
}

/** Unknown model: price high, so the spending caps still protect. */
const unknownText: Price = { input: 5, cachedInput: 5, output: 30 }

export type Usage = {
  inputTokens: number
  cachedInputTokens: number
  imageInputTokens: number
  outputTokens: number
}

export function costUsd(model: string, usage: Usage): number {
  const price = prices[model] ?? (model.startsWith('gpt-image') ? imagePrice : unknownText)
  const image = Math.min(usage.imageInputTokens, usage.inputTokens)
  const cached = Math.min(usage.cachedInputTokens, usage.inputTokens - image)
  const plain = usage.inputTokens - image - cached
  const total =
    plain * price.input +
    cached * price.cachedInput +
    image * (price.imageInput ?? price.input) +
    usage.outputTokens * price.output
  return Math.round(total) / 1_000_000
}

export function readUsage(raw: unknown): Usage {
  const usage = (raw ?? {}) as {
    input_tokens?: number
    output_tokens?: number
    input_tokens_details?: { cached_tokens?: number; image_tokens?: number }
  }
  return {
    inputTokens: Number(usage.input_tokens ?? 0),
    cachedInputTokens: Number(usage.input_tokens_details?.cached_tokens ?? 0),
    imageInputTokens: Number(usage.input_tokens_details?.image_tokens ?? 0),
    outputTokens: Number(usage.output_tokens ?? 0),
  }
}
