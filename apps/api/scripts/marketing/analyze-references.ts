/**
 * Importa e analisa a biblioteca de referências (uma chamada por imagem, só as novas ou alteradas)
 * e grava o catálogo estruturado usado pelo motor. As imagens ficam fora do Git.
 *
 *   pnpm --filter @luminix/api marketing:references [--force]
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { loadEnvFile } from 'node:process'
import sharp from 'sharp'

import { marketingConfig } from '../../src/modules/marketing/engine/config.js'
import { familyIds } from '../../src/modules/marketing/engine/families.js'
import { createOpenAi } from '../../src/modules/marketing/engine/openai.js'
import { referenceSchema } from '../../src/modules/marketing/engine/reference-schema.js'
import { parse } from '../../src/modules/marketing/engine/schemas.js'

if (existsSync('.env')) loadEnvFile('.env')

const folder = new URL('../../../../assets/marketing/templates/', import.meta.url)
const target = new URL('../../src/modules/marketing/engine/references.catalog.ts', import.meta.url)
const config = marketingConfig()
const ai = createOpenAi(config.apiKey)
const force = process.argv.includes('--force')

type Entry = Record<string, unknown> & { id: string; sha256: string }
const previous: Entry[] = existsSync(target)
  ? ((await import(target.href)) as { referenceCatalog: Entry[] }).referenceCatalog
  : []

const instructions = `Você é um diretor de arte catalogando uma peça publicitária de referência.
Descreva a LINGUAGEM VISUAL para orientar criações novas e originais.
Nunca transcreva textos, nomes, marcas, logotipos, telefones ou endereços que apareçam na peça.
Responda em português, frases curtas e concretas (posições, proporções, pesos, direção da luz).
Famílias possíveis: ${familyIds.join(', ')}.
Em "cautions" marque o que nunca deve ser imitado.`

const files = (await readdir(folder)).filter((name) => /\.(jpe?g|png|webp)$/i.test(name)).sort()
const entries: Entry[] = []
let spent = 0
let analyzed = 0
const queue = [...files]

async function work() {
  for (let file = queue.shift(); file; file = queue.shift()) {
    const bytes = await readFile(new URL(encodeURIComponent(file), folder))
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    const id = `ref-${sha256.slice(0, 10)}`
    const known = previous.find((entry) => entry.sha256 === sha256)
    if (known && !force) {
      entries.push(known)
      continue
    }
    const { width = 1, height = 1 } = await sharp(bytes).metadata()
    const small = await sharp(bytes)
      .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer()
    try {
      const result = await ai.structured({
        model: config.directionModel,
        instructions,
        content: [
          { type: 'input_text', text: 'Catalogue esta referência.' },
          {
            type: 'input_image',
            image_url: `data:image/webp;base64,${small.toString('base64')}`,
            detail: 'high',
          },
        ],
        schemaName: 'reference',
        schema: referenceSchema,
        maxOutputTokens: 3000,
      })
      spent += result.costUsd
      analyzed += 1
      entries.push({
        id,
        sha256,
        file,
        ratio: Math.round((width / height) * 100) / 100,
        ...parse<Record<string, unknown>>(referenceSchema, result.data),
      })
      console.log(`${analyzed}. ${file.slice(0, 50)} — US$ ${result.costUsd.toFixed(4)}`)
    } catch (error) {
      console.error(`FALHOU ${file}: ${(error as { detail?: string }).detail ?? error}`)
      if (known) entries.push(known)
      if ((error as { code?: string }).code === 'auth') queue.length = 0
    }
  }
}

await Promise.all([work(), work(), work(), work()])
entries.sort((a, b) => a.id.localeCompare(b.id))
await writeFile(
  target,
  `// Gerado por scripts/marketing/analyze-references.ts. Não editar à mão.
import type { Reference } from './reference-schema.js'

export const referenceCatalog: Reference[] = ${JSON.stringify(entries, null, 2)}
`,
)
console.log(
  `Catálogo: ${entries.length} referências, ${analyzed} analisadas agora, US$ ${spent.toFixed(4)}`,
)
