import { costUsd, readUsage, type Usage } from './pricing.js'

/**
 * Cliente mínimo da OpenAI (fetch). A chave só existe aqui, no servidor: nenhuma mensagem de erro
 * carrega cabeçalhos, corpo do pedido ou a resposta bruta.
 */
export type AiErrorCode =
  'not_configured' | 'auth' | 'quota' | 'rate_limit' | 'moderation' | 'invalid' | 'unavailable'

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    readonly detail = '',
    /** Custo já cobrado antes da falha (resposta paga, mas inutilizável). */
    readonly spent?: { model: string; usage: Usage; costUsd: number },
  ) {
    super(`openai_${code}`)
  }
}

export type AiResult<T> = { data: T; model: string; usage: Usage; costUsd: number }

export type ContentPart =
  | { type: 'input_text'; text: string }
  | { type: 'input_image'; image_url: string; detail?: 'low' | 'high' | 'auto' }
  | { type: 'input_file'; filename: string; file_data: string }

export type StructuredRequest = {
  model: string
  instructions: string
  content: ContentPart[]
  schemaName: string
  schema: object
  maxOutputTokens: number
  effort?: 'low' | 'medium'
}

export type ImageRequest = {
  model: string
  prompt: string
  size: string
  quality: 'low' | 'medium' | 'high'
  /** Imagens de entrada (webp/png): usa o endpoint de edição. */
  inputs?: { name: string; bytes: Buffer; type: string }[]
}

export type AiClient = {
  structured(request: StructuredRequest): Promise<AiResult<unknown>>
  image(request: ImageRequest): Promise<AiResult<Buffer>>
}

const base = 'https://api.openai.com/v1'

export function createOpenAi(apiKey: string | null): AiClient {
  async function call(path: string, body: string | FormData, timeoutMs: number) {
    if (!apiKey) throw new AiError('not_configured')
    let response: Response
    try {
      response = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}),
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw new AiError('unavailable', 'network')
    }
    const json = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!response.ok) {
      const error = (json?.error ?? {}) as { code?: string; message?: string; param?: string }
      const detail = `${response.status} ${error.code ?? ''} ${error.param ?? ''} ${String(
        error.message ?? '',
      ).replace(/sk-[\w-]+/g, 'sk-***')}`.slice(0, 300)
      if (response.status === 401) throw new AiError('auth', '401')
      if (error.code === 'insufficient_quota' || error.code === 'billing_hard_limit_reached')
        throw new AiError('quota', detail)
      if (response.status === 429) throw new AiError('rate_limit', detail)
      if (error.code === 'moderation_blocked' || error.code === 'content_policy_violation')
        throw new AiError('moderation', detail)
      throw new AiError(response.status >= 500 ? 'unavailable' : 'invalid', detail)
    }
    if (!json) throw new AiError('unavailable', 'empty')
    return json
  }

  return {
    async structured(request) {
      const json = await call(
        '/responses',
        JSON.stringify({
          model: request.model,
          instructions: request.instructions,
          input: [{ role: 'user', content: request.content }],
          max_output_tokens: request.maxOutputTokens,
          reasoning: { effort: request.effort ?? 'low' },
          store: false,
          text: {
            format: {
              type: 'json_schema',
              name: request.schemaName,
              schema: request.schema,
              strict: true,
            },
          },
        }),
        120_000,
      )
      const usage = readUsage(json.usage)
      const spent = { model: request.model, usage, costUsd: costUsd(request.model, usage) }
      const output = (json.output ?? []) as {
        type: string
        content?: { type: string; text?: string }[]
      }[]
      const text = output
        .flatMap((item) => (item.type === 'message' ? (item.content ?? []) : []))
        .map((part) => (part.type === 'output_text' ? (part.text ?? '') : ''))
        .join('')
      try {
        return { data: JSON.parse(text) as unknown, ...spent }
      } catch {
        throw new AiError('invalid', 'unreadable structured output', spent)
      }
    },

    async image(request) {
      const fields = {
        model: request.model,
        prompt: request.prompt,
        size: request.size,
        quality: request.quality,
        // Smaller than PNG and stored as it comes: less memory on the API machine.
        output_format: 'webp',
        output_compression: 92,
        n: 1,
      }
      let body: string | FormData
      if (request.inputs?.length) {
        const form = new FormData()
        for (const [key, value] of Object.entries(fields)) form.append(key, String(value))
        for (const input of request.inputs)
          form.append(
            'image[]',
            new Blob([new Uint8Array(input.bytes)], { type: input.type }),
            input.name,
          )
        body = form
      } else body = JSON.stringify(fields)
      const json = await call(
        request.inputs?.length ? '/images/edits' : '/images/generations',
        body,
        300_000,
      )
      const usage = readUsage(json.usage)
      const spent = { model: request.model, usage, costUsd: costUsd(request.model, usage) }
      const encoded = (json.data as { b64_json?: string }[] | undefined)?.[0]?.b64_json
      if (!encoded) throw new AiError('invalid', 'image missing', spent)
      return { data: Buffer.from(encoded, 'base64'), ...spent }
    },
  }
}
