/**
 * JSON Schema (modo estrito da OpenAI: todo campo obrigatório, sem extras) escrito uma vez e usado
 * para pedir e para conferir a resposta.
 */
export type Schema =
  | { type: 'string'; enum?: readonly string[]; description?: string }
  | { type: 'number'; minimum?: number; maximum?: number; description?: string }
  | { type: 'boolean'; description?: string }
  | { type: 'array'; items: Schema; description?: string }
  | {
      type: 'object'
      properties: Record<string, Schema>
      required: string[]
      additionalProperties: false
      description?: string
    }

export const text = (description?: string): Schema => ({
  type: 'string',
  ...(description ? { description } : {}),
})
export const oneOf = (values: readonly string[], description?: string): Schema => ({
  type: 'string',
  enum: values,
  ...(description ? { description } : {}),
})
export const num = (minimum: number, maximum: number, description?: string): Schema => ({
  type: 'number',
  minimum,
  maximum,
  ...(description ? { description } : {}),
})
export const flag = (description?: string): Schema => ({
  type: 'boolean',
  ...(description ? { description } : {}),
})
export const list = (items: Schema, description?: string): Schema => ({
  type: 'array',
  items,
  ...(description ? { description } : {}),
})
export const object = (properties: Record<string, Schema>, description?: string): Schema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
  ...(description ? { description } : {}),
})

/** Confere e normaliza: números são limitados à faixa; o resto precisa bater exatamente. */
export function parse<T>(schema: Schema, value: unknown, path = '$'): T {
  const fail = () => {
    throw new Error(`Invalid response at ${path}`)
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string' || (schema.enum && !schema.enum.includes(value))) fail()
    return value as T
  }
  if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail()
    return Math.min(
      schema.maximum ?? Infinity,
      Math.max(schema.minimum ?? -Infinity, value as number),
    ) as T
  }
  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') fail()
    return value as T
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) fail()
    return (value as unknown[]).map((item, index) =>
      parse(schema.items, item, `${path}[${index}]`),
    ) as T
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail()
  const source = value as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(schema.properties).map(([key, child]) => [
      key,
      parse(child, source[key], `${path}.${key}`),
    ]),
  ) as T
}
