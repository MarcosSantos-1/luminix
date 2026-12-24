/**
 * Reads the contacts of a phone (.vcf) or of a spreadsheet (.xlsx, .csv) in the browser, with no
 * dependency. Only name and phone are kept: nothing else of the file ever leaves the device.
 */

export type FoundContact = { name: string; phones: string[] }
export type Contact = { name: string; phone: string }
export type ImportPlan = {
  contacts: Contact[]
  /** Numbers saved without area code: they need one before being imported. */
  missingAreaCode: number
  /** No name, no phone, or a number that cannot be a WhatsApp. */
  skipped: number
}
export class ContactsFileError extends Error {
  reason: 'old-excel' | 'unknown' | 'empty'
  constructor(reason: ContactsFileError['reason']) {
    super(reason)
    this.reason = reason
  }
}

const NAME_MAX = 120

/** "🌸 Amélia dos bolos" → "Amélia": the only part of the name an invite shows. */
export function inviteFirstName(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, ''))
      .find(Boolean) ?? ''
  )
}

function cleanName(name: string) {
  return Array.from(
    name
      .replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f/gu, ' ')
      .replace(/[\p{Cc}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, NAME_MAX)
    .join('')
    .trim()
}

const validAreaCode = (digits: string) => /^[1-9][1-9]/.test(digits)

/** National digits (area code + number) to E.164; old mobiles get the ninth digit. */
function brazilian(digits: string) {
  if (!validAreaCode(digits)) return null
  if (digits.length === 11) return digits[2] === '9' ? `+55${digits}` : null
  if (digits.length !== 10) return null
  return /[6-9]/.test(digits[2]) ? `+55${digits.slice(0, 2)}9${digits.slice(2)}` : `+55${digits}`
}

/** A phone as people save it. `missing` means only the area code is lacking. */
export function readPhone(raw: string, areaCode = ''): { phone: string } | 'missing' | null {
  const text = raw.trim()
  let digits = text.replace(/\D/g, '')
  if (!digits || /^0[3589]00/.test(digits)) return null
  const international = text.startsWith('+') || digits.startsWith('00')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (international && !digits.startsWith('55'))
    return /^[1-9]\d{7,14}$/.test(digits) ? { phone: `+${digits}` } : null
  if (digits.startsWith('55') && digits.length >= 12) digits = digits.slice(2)
  const trunk = digits.startsWith('0')
  digits = digits.replace(/^0+/, '')
  // 0 + carrier + area code + number, as old phones dialled: 0 15 11 99999-9999.
  if (trunk && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2)
  if (digits.length === 8 || (digits.length === 9 && digits.startsWith('9'))) {
    if (!validAreaCode(areaCode)) return 'missing'
    digits = areaCode + digits
  }
  const phone = brazilian(digits)
  return phone ? { phone } : null
}

const isMobile = (phone: string) => !phone.startsWith('+55') || phone.length === 14

/** One number per contact (the mobile, when there are several) and one contact per number. */
export function planContacts(found: FoundContact[], areaCode = ''): ImportPlan {
  const byPhone = new Map<string, Contact>()
  let missingAreaCode = 0
  let skipped = 0
  for (const item of found) {
    const name = cleanName(item.name)
    const read = item.phones.map((phone) => readPhone(phone, areaCode))
    const phones = read.flatMap((value) => (value && value !== 'missing' ? [value.phone] : []))
    const phone = phones.find(isMobile) ?? phones[0]
    if (name && phone) {
      if (!byPhone.has(phone)) byPhone.set(phone, { name, phone })
    } else if (name && read.includes('missing')) missingAreaCode += 1
    else skipped += 1
  }
  const contacts = [...byPhone.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return { contacts, missingAreaCode, skipped }
}

// --- vCard -------------------------------------------------------------------------------------

function quotedPrintable(value: string, charset: string) {
  const bytes: number[] = []
  const encoder = new TextEncoder()
  for (let i = 0; i < value.length; i++) {
    const hex = value[i] === '=' ? value.slice(i + 1, i + 3) : ''
    if (/^[0-9a-f]{2}$/i.test(hex)) {
      bytes.push(parseInt(hex, 16))
      i += 2
    } else bytes.push(...encoder.encode(value[i]))
  }
  try {
    return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes))
  } catch {
    return new TextDecoder().decode(new Uint8Array(bytes))
  }
}

const unescapeVcf = (value: string) =>
  value.replace(/\\([nN,;:\\])/g, (_, char: string) => (/n/i.test(char) ? ' ' : char))

export function parseVcf(text: string): FoundContact[] {
  const lines = text
    .replace(/\r\n?/g, '\n')
    // Folded lines continue with a space or tab.
    .replace(/\n[ \t]/g, '')
    .split('\n')
  const contacts: FoundContact[] = []
  let current: { full: string; parts: string; company: string; phones: string[] } | null = null
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const [rawKey, ...params] = line.slice(0, colon).split(';')
    // "item1.TEL" is how iPhones group a number with its label.
    const key = rawKey.replace(/^.*\./, '').trim().toUpperCase()
    if (key === 'BEGIN') {
      current = { full: '', parts: '', company: '', phones: [] }
      continue
    }
    if (!current) continue
    if (key === 'END') {
      contacts.push({
        name: current.full || current.parts || current.company,
        phones: current.phones,
      })
      current = null
      continue
    }
    if (!['FN', 'N', 'ORG', 'TEL'].includes(key)) continue
    const quoted = params.some((param) => /quoted-printable/i.test(param))
    // Quoted-printable breaks long lines with a trailing "=".
    while (quoted && line.endsWith('=') && i + 1 < lines.length)
      line = line.slice(0, -1) + lines[++i]
    let value = line.slice(colon + 1).trim()
    if (quoted) {
      const charset = params.find((param) => /^charset=/i.test(param))?.slice(8) ?? ''
      value = quotedPrintable(value, charset)
    }
    if (key === 'TEL') current.phones.push(value.replace(/^tel:/i, ''))
    else if (key === 'FN') current.full = unescapeVcf(value).trim()
    else {
      // Split only on separators, never on an escaped ";".
      const pieces = value.split(/(?<!\\);/).map((piece) => unescapeVcf(piece).trim())
      if (key === 'ORG') current.company = pieces.filter(Boolean).join(' ')
      else current.parts = [pieces[1], pieces[2], pieces[0]].filter(Boolean).join(' ')
    }
  }
  return contacts
}

// --- Spreadsheets ------------------------------------------------------------------------------

export function parseCsv(text: string): string[][] {
  // Excel in Portuguese separates with ";"; Google with ",". Quoted text does not count.
  const sample = text.slice(0, 20_000).replace(/"[^"]*"/g, '')
  const separator = [';', '\t', ','].reduce((best, item) =>
    sample.split(item).length > sample.split(best).length ? item : best,
  )
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') {
        cell += '"'
        i += 1
      } else quoted = false
    } else if (char === '"' && !cell) quoted = true
    else if (char === separator) {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      rows.push([...row, cell])
      row = []
      cell = ''
    } else cell += char
  }
  if (cell || row.length) rows.push([...row, cell])
  return rows
}

async function unzip(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1
  if (end < 0) throw new ContactsFileError('unknown')
  const entries = new Map<string, () => Promise<string>>()
  let at = view.getUint32(end + 16, true)
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new ContactsFileError('unknown')
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
    entries.set(name, async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      const data = bytes.slice(start, start + size)
      if (method === 0) return new TextDecoder().decode(data)
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      return new Response(stream).text()
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}

const unescapeXml = (value: string) =>
  value.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, hex, dec, name) =>
    name
      ? { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[String(name).toLowerCase()]!
      : String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)),
  )
const xmlText = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)]
    .map((match) => unescapeXml(match[1] ?? ''))
    .join('')

function columnIndex(ref: string) {
  let index = 0
  for (const char of ref.replace(/\d/g, '')) index = index * 26 + char.charCodeAt(0) - 64
  return index - 1
}

/** Excel may store a phone as 1.1999998888E10; only an exact number is worth reading back. */
function plainNumber(value: string) {
  const match = /^(\d)\.?(\d*)E\+?(\d+)$/i.exec(value.trim())
  if (!match) return value
  return match[2].length + 1 >= Number(match[3]) ? Number(value).toFixed(0) : ''
}

/** Every sheet of the workbook, each as rows of text. */
export async function parseXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<string[][][]> {
  const files = await unzip(bytes)
  const sheets = [...files.keys()]
    .filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  if (!sheets.length) throw new ContactsFileError('unknown')
  const sharedXml = (await files.get('xl/sharedStrings.xml')?.()) ?? ''
  const shared = [...sharedXml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((match) =>
    xmlText(match[1] ?? ''),
  )
  const result: string[][][] = []
  for (const name of sheets) {
    const xml = await files.get(name)!()
    const rows: string[][] = []
    for (const [, body = ''] of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row: string[] = []
      for (const [, attributes, inner = ''] of body.matchAll(
        /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
      )) {
        const ref = /\br="([A-Z]+)\d+"/.exec(attributes)?.[1]
        const type = /\bt="(\w+)"/.exec(attributes)?.[1]
        const value = unescapeXml(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '')
        row[ref ? columnIndex(ref) : row.length] =
          type === 's'
            ? (shared[Number(value)] ?? '')
            : type === 'inlineStr'
              ? xmlText(inner)
              : plainNumber(value)
      }
      rows.push(Array.from(row, (cell) => cell ?? ''))
    }
    result.push(rows)
  }
  return result
}

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[_\s]+/g, ' ')
    .trim()

const phoneHeader = /\b(whats ?app|whats|zap|celular|cel|telefone|tel|fone|phone|mobile|numero)\b/
const notPhone = /\b(label|type|tipo|fax|rua|endereco|pedido)\b/
const fullName =
  /^(nome|name|nome completo|full name|display name|nome d[aeo] cliente|clientes?|contatos?|pacientes?)$/
const givenName = /^(first name|given name|primeiro nome)$/
const middleName = /^(middle name|additional name|nome do meio)$/
const familyName = /^(last name|family name|sobrenome|ultimo nome)$/

const looksLikePhone = (cell: string) =>
  /^[+\d\s().-]+$/.test(cell.trim()) && readPhone(cell) !== null

/** Finds the name and phone columns by their titles or, without titles, by what they hold. */
export function contactsFromRows(rows: string[][]): FoundContact[] {
  let header = -1
  let phones: number[] = []
  let names: number[] = []
  for (let r = 0; r < Math.min(rows.length, 10) && header < 0; r++) {
    const titles = rows[r].map(fold)
    const found = titles.flatMap((title, c) =>
      phoneHeader.test(title) && !notPhone.test(title) && !/\d{6}/.test(title) ? [c] : [],
    )
    if (!found.length) continue
    header = r
    phones = found
    const at = (pattern: RegExp) => titles.findIndex((title) => pattern.test(title))
    const parts = [at(givenName), at(middleName), at(familyName)]
    const full = at(fullName)
    names = (parts[0] >= 0 ? parts : full >= 0 ? [full, parts[2]] : []).filter((c) => c >= 0)
  }
  const data = rows.slice(header + 1)
  const width = data.reduce((most, row) => Math.max(most, row.length), 0)
  const busiest = (test: (cell: string) => boolean, except: number[]) => {
    let best = -1
    let most = 0
    for (let c = 0; c < width; c++) {
      if (except.includes(c)) continue
      const count = data.reduce((sum, row) => sum + (test(row[c] ?? '') ? 1 : 0), 0)
      if (count > most) [best, most] = [c, count]
    }
    return best
  }
  if (!phones.length) phones = [busiest(looksLikePhone, [])].filter((c) => c >= 0)
  if (!phones.length) return []
  if (!names.length)
    names = [busiest((cell) => /\p{L}{2}/u.test(cell) && !cell.includes('@'), phones)].filter(
      (c) => c >= 0,
    )
  return data
    .filter((row) => row.some((cell) => cell.trim()))
    .map((row) => ({
      name: names
        .map((c) => (row[c] ?? '').trim())
        .filter(Boolean)
        .join(' '),
      // Google joins several numbers in one cell with ":::".
      phones: phones.flatMap((c) =>
        (row[c] ?? '')
          .split(/:::|[;,/\n]|\bou\b/)
          .map((phone) => phone.trim())
          .filter(Boolean),
      ),
    }))
}

function decode(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // CSV saved by Excel on Windows.
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** The file is recognized by its content: phones often lose or change the extension. */
export async function readContactsFile(file: Blob): Promise<FoundContact[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!bytes.length) throw new ContactsFileError('empty')
  let found: FoundContact[]
  if (bytes[0] === 0x50 && bytes[1] === 0x4b)
    found = (await parseXlsx(bytes)).flatMap((rows) => contactsFromRows(rows))
  else if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new ContactsFileError('old-excel')
  else {
    const text = decode(bytes)
    if (/^\s*BEGIN:VCARD/im.test(text.slice(0, 2000))) found = parseVcf(text)
    // Binary files (photos, PDFs) are not spreadsheets.
    else if (text.startsWith('%PDF') || text.slice(0, 2000).includes('\u0000'))
      throw new ContactsFileError('unknown')
    else found = contactsFromRows(parseCsv(text))
  }
  if (!found.length) throw new ContactsFileError('empty')
  return found
}
