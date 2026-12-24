/*
 * Gera components/manager/manager-light.generated.css: a versão clara (modo "Claro" de
 * "Ajustar design") de cada regra dos CSS do gestor que usa branco/preto translúcido pensado para
 * fundo escuro. O escuro continua sendo a fonte da verdade; nada do que ele define é alterado.
 *
 *   pnpm --filter @luminix/admin light:generate
 *
 * Regras de conversão (sempre sob :root[data-manager-mode='light']):
 *   - texto branco (color/fill/stroke)  -> tinta escura, mantendo a opacidade;
 *   - fundo branco translúcido          -> tinta escura bem suave (vira "camada" sobre o cartão);
 *   - fundo preto translúcido           -> idem, mais suave (campos e cavidades);
 *   - borda/contorno branco translúcido -> --ml-line;
 *   - gradientes com branco translúcido -> mesma troca do fundo.
 *   - peça de ícone / etiqueta em tom pastel -> cor cheia com branco (nada de pastel no claro);
 *   - borda com tinta do tema (highlight N%)  -> --ml-line (ou --ml-line-strong em hover/seleção);
 *   - regra posterior que desfaz uma convertida é repetida, senão a convertida venceria por peso.
 *   Fica como está: texto branco sobre fundo colorido (gradiente/accent, botões primários,
 *   estados selecionados), sombras e véus (overlay/backdrop/scrim).
 * Exceções e retoques à mão ficam em manager-light.css (carregado depois).
 * Fora do escopo: o editor do site (site-editor.css), que é uma página própria, fora do gestor.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'
import * as prettier from 'prettier'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outFile = join(root, 'components/manager/manager-light.generated.css')
const PREFIX = ":root[data-manager-mode='light']"

const sources = [
  'app/dashboard/manager.css',
  'components/payments/connect-panel.css',
  'components/payments/receipts.css',
  'components/ui/fields.css',
  'components/ui/color-picker.css',
  'components/ui/scrollbar.css',
]
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else if (name.endsWith('.css') && !/manager-light|manager-appearance/.test(name))
      sources.push(relative(root, path).replaceAll('\\', '/'))
  }
}
walk(join(root, 'components/manager'))

const colorToken =
  /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{4}\b|#[0-9a-fA-F]{3}\b|\brgba?\([^)]*\)|\bwhite\b|\bblack\b/g

/** { r, g, b, a } de um token de cor simples, ou null (var(), color-mix etc.). */
function parseColor(token) {
  const t = token.toLowerCase()
  if (t === 'white') return { r: 255, g: 255, b: 255, a: 1 }
  if (t === 'black') return { r: 0, g: 0, b: 0, a: 1 }
  if (t.startsWith('#')) {
    let h = t.slice(1)
    if (h.length <= 4) h = [...h].map((c) => c + c).join('')
    const n = (i) => parseInt(h.slice(i, i + 2), 16)
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
  }
  const m = t.match(/rgba?\(([^)]*)\)/)
  if (!m) return null
  const p = m[1].split(/[\s,/]+/).filter(Boolean)
  if (p.length < 3 || p.slice(0, 3).some((v) => Number.isNaN(Number(v)))) return null
  let a = 1
  if (p[3] !== undefined) a = p[3].endsWith('%') ? parseFloat(p[3]) / 100 : Number(p[3])
  return { r: +p[0], g: +p[1], b: +p[2], a }
}
function rgbToHsl({ r, g, b }) {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const sat = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h * 60, s: sat, l }
}
const luminance = ({ r, g, b }) => {
  const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
/** Tom claro/pastel (texto pensado para fundo escuro)? Branco puro fica de fora (tem regra própria). */
const isPastel = (c) => c && !isWhite(c) && !isBlack(c) && luminance(c) >= 0.38
/** O mesmo tom, escurecido o bastante para ler sobre branco. Cinza claro vira a tinta suave. */
function darken(c) {
  const { h, s } = rgbToHsl(c)
  if (s < 0.14) return ink(Math.min(1, c.a))
  const sat = Math.round(Math.min(0.85, Math.max(s, 0.45)) * 100)
  const out = `hsl(${Math.round(h)} ${sat}% 27%`
  return c.a < 0.98 ? `${out} / ${Math.round(c.a * 100)}%)` : `${out})`
}
/** Fundo escuro e translúcido (marrom, verde-escuro...) vira o mesmo tom bem claro. */
const isDarkTint = (c) =>
  c && !isBlack(c) && c.a < 0.85 && luminance(c) < 0.12 && rgbToHsl(c).s > 0.12
function lightTint(c) {
  const { h, s } = rgbToHsl(c)
  return `hsl(${Math.round(h)} ${Math.round(Math.min(s, 0.9) * 100)}% 94%)`
}
/** Borda pastel/translúcida: o mesmo tom, mais escuro, para aparecer sobre branco. */
function borderTone(c) {
  const { h, s } = rgbToHsl(c)
  return `hsl(${Math.round(h)} ${Math.round(Math.max(s, 0.4) * 100)}% 45% / ${Math.round(Math.min(1, c.a * 1.3) * 100)}%)`
}
const isWhite = (c) => c && c.r >= 250 && c.g >= 250 && c.b >= 250
const isBlack = (c) => c && c.r <= 12 && c.g <= 12 && c.b <= 12
const pct = (a) => `${Math.max(1, Math.round(a * 100))}%`
const ink = (a) =>
  a >= 0.98 ? 'var(--ml-ink)' : `color-mix(in srgb, var(--ml-ink) ${pct(a)}, transparent)`

const textProps = /^(color|fill|stroke|caret-color|-webkit-text-fill-color)$/
const bgProps = /^(background|background-color|background-image)$/
const borderProps =
  /^(border(-(top|right|bottom|left|block|inline|start|end))*(-color)?|outline(-color)?|column-rule(-color)?)$/
const veil = /overlay|backdrop|scrim|veil|dim\b/i
/** Estados (hover/selecionado) e pecinhas finas precisam de tinta visível, não de branco liso. */
const tintSelector =
  /:hover|:focus|:active|:disabled|\[aria-pressed|\[aria-selected|\[aria-current|\[data-|is-active|is-selected|skeleton|track|progress|meter|divider|separator|\brule\b|handle|thumb|switch|kbd|badge|chip|pill|tag\b|dot\b/i
const keepWhiteSelector =
  /button--primary|lx-neon|is-selected|is-active|is-picked|is-on\b|aria-pressed=['"]?true|aria-selected=['"]?true|aria-checked=['"]?true|aria-current(?!=['"]?false)|data-selected|data-pressed|--danger|--accent|-cta\b|\.chip--accent/

/** O fundo da regra é colorido (accent, gradiente ou cor opaca)? Então o texto branco fica. */
function hasColoredBg(rule) {
  let colored = false
  rule.walkDecls(bgProps, (d) => {
    // color-mix(cor N%, outra) com N < 60 é uma tinta suave, não um fundo colorido.
    const v = d.value
      .replace(/\s+/g, ' ')
      .replace(/\(\s+/g, '(')
      .replace(/\s+\)/g, ')')
      .replace(
        /color-mix\(in srgb,\s*(?:var\([^)]*\)|#[0-9a-fA-F]{3,8}|[a-z]+)\s+(\d{1,2})%\s*,[^()]*\)/g,
        (all, n) => (Number(n) < 60 ? '' : all),
      )
    if (/var\(--space-(accent|neon|accent-soft|accent-2)/.test(v)) colored = true
    for (const token of v.match(colorToken) ?? []) {
      const c = parseColor(token)
      if (c && c.a >= 0.6 && !isWhite(c) && !isBlack(c)) colored = true
      if (c && isBlack(c) && c.a >= 0.6) colored = true
    }
  })
  return colored
}

/**
 * "is-on" também marca situação ("Pago", "Agenda liberada"): letra pastel, sem a cor do tema. Essa
 * segue a conversão normal; só o selecionado de verdade guarda o texto branco.
 */
function keepsWhite(selector, rule) {
  if (!keepWhiteSelector.test(selector)) return false
  if (keepWhiteSelector.test(selector.replace(/\.?is-on\b/g, ''))) return true
  let pastel = false
  let themed = false
  rule.walkDecls((d) => {
    if (d.prop === 'color' && isPastel(parseColor(d.value.trim()))) pastel = true
    if (bgProps.test(d.prop) && d.value.includes('var(--space-')) themed = true
  })
  return !pastel || themed
}

/** Texto branco declarado sobre fundo colorido: preenchimento forte, que não pode ser suavizado. */
function isStrongFill(rule) {
  let white = false
  rule.walkDecls('color', (d) => {
    if (isWhite(parseColor(d.value.trim()))) white = true
  })
  return white && hasColoredBg(rule)
}

/**
 * Peças pequenas que no escuro são "pastel sobre pastel translúcido" (ícone de cartão, etiqueta de
 * situação). No claro ficam com a cor cheia e o conteúdo branco. Retorna as declarações ou null.
 */
const solidPiece = /(?:-icon|-tag|-badge)(?:[.:[][^\s>+~]*)?$/
const themeTint =
  /color-mix\(in srgb,\s*var\(--(?:space|qm)-(?:accent|highlight|light)[^)]*\)\s+(\d{1,2})%/
function solidDecls(rule) {
  const parts = rule.selector.split(/,(?![^(]*\))/).map((part) => part.trim())
  if (!parts.every((part) => solidPiece.test(part))) return null
  let bg = null
  let color = null
  rule.each((d) => {
    if (d.type !== 'decl') return
    if (bgProps.test(d.prop)) bg = d.value.replace(/\s+/g, ' ').replace(/\(\s+/g, '(')
    if (d.prop === 'color') color = d.value.trim()
  })
  if (!bg || /gradient|url\(/.test(bg)) return null
  const tint = bg.match(themeTint)
  if (tint && Number(tint[1]) < 60) return ['  color: #fff;', '  background: var(--ml-fill);']
  const tone = parseColor(bg.trim())
  if (!tone || tone.a >= 0.6 || isWhite(tone) || isBlack(tone)) return null
  const base = isPastel(parseColor(color ?? '')) ? parseColor(color) : tone
  const { h, s } = rgbToHsl(base)
  if (s < 0.14) return null
  return ['  color: #fff;', `  background: ${strongTone(h)};`]
}
/** Cor cheia de um tom: âmbar no lugar do amarelo (que escurecido vira marrom), verde mais fechado. */
const strongTone = (h) =>
  h > 20 && h < 65
    ? '#b4540a'
    : `hsl(${Math.round(h)} 72% ${h >= 65 && h < 170 ? 29 : h >= 170 && h < 200 ? 32 : 42}%)`
/** Barrinhas, pontos e marcadores: sem texto, o pastel vira a cor cheia. */
const tinyPiece = /(?:\si|::before|::after|-bar|-dot|-fill)$/

/** Aplica fn aos pedaços do valor que ficam fora de var(...) (o fallback de var já é a cor do escuro). */
function mapOutsideVar(value, fn) {
  return value
    .split(/(var\((?:[^()]|\([^()]*\))*\))/)
    .map((part) => (part.startsWith('var(') ? part : fn(part)))
    .join('')
}

/** Troca os tokens de cor de um valor segundo o tipo da propriedade. Retorna null se nada mudou. */
function convert(prop, value, rule) {
  value = value.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
  const selector = rule.selector
  if (textProps.test(prop)) {
    if (keepsWhite(selector, rule) || hasColoredBg(rule)) return null
    let changed = false
    const out = mapOutsideVar(value, (part) =>
      part.replace(colorToken, (token) => {
        const c = parseColor(token)
        if (isWhite(c)) {
          changed = true
          return ink(c.a)
        }
        if (isPastel(c)) {
          changed = true
          return darken(c)
        }
        return token
      }),
    )
    return changed ? out : null
  }
  if (bgProps.test(prop)) {
    if (veil.test(selector)) return null
    // Preenchimento forte: só perde a transparência, que sobre branco lavaria a cor.
    if (isStrongFill(rule)) {
      const full = value.replace(
        /color-mix\(in srgb,\s*var\(--space-accent[^)]*\)\s+\d{1,2}%\s*,\s*transparent\)/g,
        'var(--ml-accent)',
      )
      return full !== value ? full : null
    }
    let changed = false
    // Selecionado/ativo/primário: texto branco, então o fundo vira o accent cheio (e não vidro).
    if (keepsWhite(selector, rule)) {
      const solid = value.replace(
        /color-mix\(in srgb,\s*var\(--space-(?:accent|highlight)[^)]*\)\s+\d{1,2}%\s*,\s*(?:[^()]|\([^()]*\))*\)/g,
        'var(--ml-accent)',
      )
      return solid !== value ? solid : null
    }
    // Tinta do accent (color-mix(accent N%, algo), N < 60): no escuro é N% de rosa sobre vidro
    // escuro; no claro vira ~30% disso sobre BRANCO opaco, para o cartão ficar branco com um toque.
    if (!keepsWhite(selector, rule)) {
      const softer = value.replace(
        /color-mix\(in srgb,\s*(var\(--space-(?:accent|highlight)[^)]*\))\s+(\d{1,2})%\s*,\s*(?:[^()]|\([^()]*\))*\)/g,
        (all, accent, n) =>
          Number(n) < 60
            ? `color-mix(in srgb, ${accent} ${Math.max(4, Math.round(Number(n) * 0.3))}%, #fff)`
            : all,
      )
      if (softer !== value) {
        changed = true
        value = softer
      }
    }
    const out = mapOutsideVar(value, (part) =>
      part.replace(colorToken, (token) => {
        const c = parseColor(token)
        // Vidro fraco (branco < 11%): no claro é cartão branco. Mais forte, ou estado/pecinha: tinta.
        if (isWhite(c) && c.a < 0.11 && !tintSelector.test(selector)) {
          changed = true
          return '#fff'
        }
        if (isWhite(c) && c.a < 0.5) {
          changed = true
          return ink(c.a * 0.5)
        }
        if (isBlack(c) && c.a < 0.5) {
          changed = true
          return ink(c.a * 0.35)
        }
        if (isDarkTint(c)) {
          changed = true
          return lightTint(c)
        }
        if (isPastel(c) && c.a > 0.9 && tinyPiece.test(selector) && rgbToHsl(c).s > 0.2) {
          changed = true
          return strongTone(rgbToHsl(c).h).replace('72%', '62%')
        }
        return token
      }),
    )
    return changed ? out : null
  }
  if (borderProps.test(prop)) {
    let changed = false
    // Borda na cor clara do tema: no claro o highlight é escuro e viraria um contorno vinho.
    const line = /:hover|:focus|focused|=['"]?true|is-selected|is-active|is-on\b/.test(selector)
      ? 'var(--ml-line-strong)'
      : 'var(--ml-line)'
    value = value.replace(
      /color-mix\(in srgb,\s*var\(--(?:space|qm)-(?:accent|highlight|light)[^)]*\)\s+(\d{1,2})%\s*,\s*(?:[^()]|\([^()]*\))*\)/g,
      (all, n) => {
        if (Number(n) >= 70) return all
        changed = true
        return line
      },
    )
    const out = mapOutsideVar(value, (part) =>
      part.replace(colorToken, (token) => {
        const c = parseColor(token)
        if ((isWhite(c) || isBlack(c)) && c.a < 1) {
          changed = true
          return 'var(--ml-line)'
        }
        if (c && c.a < 0.9 && (isPastel(c) || isDarkTint(c))) {
          changed = true
          return borderTone(c)
        }
        return token
      }),
    )
    return changed ? out : null
  }
  return null
}

function prefixSelector(selector) {
  return selector
    .split(/,(?![^(]*\))/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (/^(html|:root|body)\b/.test(part) ? null : `${PREFIX} ${part}`))
    .filter(Boolean)
    .join(',\n')
}

const skipAtRules = new Set([
  'keyframes',
  '-webkit-keyframes',
  'font-face',
  'property',
  'import',
  'charset',
])

/** Um degradê inteiro que começa na cor de destaque do tema. */
const accentGradient = /^linear-gradient\([^,()]*,\s*var\(--space-accent,[^;]*\)$/

/** Declaração de fundo cheio (cor do tema ou cor escura opaca), que pede texto branco. */
function isFullBg(decl) {
  const value = decl.match(/^\s+background[\w-]*:\s*(.+?);$/)?.[1]
  if (!value) return false
  if (/var\(--ml-(accent|fill)\)/.test(value)) return true
  const c = parseColor(value)
  return Boolean(c) && c.a > 0.6 && luminance(c) < 0.25
}

/** Letra escura sobre selo pastel: continua legível no claro. */
const isDarkText = (value) => {
  const c = parseColor(value.trim())
  return Boolean(c) && luminance(c) < 0.12
}

/** Valor escuro repetido no claro, sem branco sobre branco nem degradê para fora do tema. */
function keepValue({ prop, value, parent }) {
  if (bgProps.test(prop) && accentGradient.test(value)) return 'var(--ml-fill)'
  // Dentro de um item selecionado (que é cheio) o véu branco continua certo.
  const inside = /\[aria-[^\]]*true[^\]]*\]\s+[\w.>]/.test(parent.selector)
  if (!inside && bgProps.test(prop) && /^#fff(fff)?[0-9a-f]{2}$/i.test(value))
    return 'var(--ml-tint)'
  if (borderProps.test(prop) && /^#fff(fff)?$/i.test(value)) return 'var(--ml-accent)'
  return value
}

const stateParts =
  /\[(aria|data)-[^\]]*\]|:(hover|active|focus|focus-visible|not\([^)]*\))(?![\w-])|\.is-[\w-]+/g

/** `background` cobre `background-color`, `border` cobre `border-color`... */
const family = (prop) => prop.split('-')[0]

function transform(container, emitted = new Set()) {
  const out = []
  container.each((node) => {
    if (node.type === 'rule') {
      const parts = node.selector.split(/,(?![^(]*\))/).map((part) => part.trim())
      const solid = solidDecls(node)
      const decls = solid ? [...solid] : []
      if (solid) parts.forEach((part) => emitted.add(`${part}|color`).add(`${part}|background`))
      node.each((child) => {
        if (child.type !== 'decl') return
        if (solid && (child.prop === 'color' || bgProps.test(child.prop))) return
        const converts =
          textProps.test(child.prop) || bgProps.test(child.prop) || borderProps.test(child.prop)
        if (!converts) return
        const keys = parts.map((part) => `${part}|${family(child.prop)}`)
        // A peça sem o estado (selecionado, hover...): se ela foi convertida, o estado precisa voltar.
        // Só fundo e borda: texto claro de um estado sem fundo cheio sumiria no cartão branco.
        const bases =
          child.prop === 'color' && !isDarkText(child.value)
            ? []
            : parts.map((part) => `${part.replace(stateParts, '')}|${family(child.prop)}`)
        const next = convert(child.prop, child.value, node)
        // Preenchimento forte fica igual, mas repetido: a versão clara da peça sem estado pesa mais.
        const undo =
          next === null &&
          ([...keys, ...bases].some((key) => emitted.has(key)) ||
            (bgProps.test(child.prop) && isStrongFill(node)) ||
            (child.prop === 'color' && isWhite(parseColor(child.value)) && isStrongFill(node)))
        if (next === null && !undo) return
        keys.forEach((key) => emitted.add(key))
        // Degradê do destaque para um vinho fixo (#8d0c4c) destoa nos outros temas: usa o do tema.
        const kept = keepValue(child)
        decls.push(`  ${child.prop}: ${next ?? kept}${child.important ? ' !important' : ''};`)
      })
      // O selecionado ganhou o fundo cheio do tema: o texto dele precisa ser branco.
      if (decls.some(isFullBg) && !decls.some((d) => /^\s+color:/.test(d)))
        decls.push('  color: #fff;')
      const selector = prefixSelector(node.selector)
      if (decls.length && selector) out.push(`${selector} {\n${decls.join('\n')}\n}`)
    } else if (node.type === 'atrule' && node.nodes && !skipAtRules.has(node.name)) {
      const inner = transform(node, emitted)
      if (inner.length) out.push(`@${node.name} ${node.params} {\n${inner.join('\n')}\n}`)
    }
  })
  return out
}

let total = 0
const chunks = []
for (const file of sources) {
  const css = readFileSync(join(root, file), 'utf8')
  const rules = transform(postcss.parse(css, { from: file }))
  if (!rules.length) continue
  total += rules.length
  chunks.push(`/* ${file} */\n${rules.join('\n')}`)
}

const header = `/*
 * GERADO por scripts/generate-manager-light.mjs: não edite à mão.
 * Rode "pnpm --filter @luminix/admin light:generate" depois de mudar cores dos CSS do gestor.
 * Retoques e exceções ficam em manager-light.css.
 */
`
// Mesmo formato do restante do repositório (pnpm format:check).
const raw = `${header}\n${chunks.join('\n\n')}\n`
const config = (await prettier.resolveConfig(outFile)) ?? {}
writeFileSync(outFile, await prettier.format(raw, { ...config, filepath: outFile }))
console.log(`${total} regras em ${chunks.length} arquivos -> ${relative(root, outFile)}`)
