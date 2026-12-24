import assert from 'node:assert/strict'
import test from 'node:test'
import { deflateRawSync } from 'node:zlib'
import {
  contactsFromRows,
  inviteFirstName,
  parseCsv,
  parseVcf,
  planContacts,
  readContactsFile,
  readPhone,
} from '../lib/contacts-import.ts'
import { workbook } from '../lib/xlsx.ts'

const read = async (content) => planContacts(await readContactsFile(new Blob([content])))

test('reads phones the way people save them', () => {
  const cases = {
    '(11) 98765-4321': '+5511987654321',
    '+55 11 98765-4321': '+5511987654321',
    5511987654321: '+5511987654321',
    '011 98765-4321': '+5511987654321',
    '0 15 11 98765-4321': '+5511987654321',
    '11 8765-4321': '+5511987654321',
    '(11) 3456-7890': '+551134567890',
    // Area code 55 (RS), not the country code.
    '55 99123-4567': '+5555991234567',
    '+351 912 345 678': '+351912345678',
    '0055 11 98765-4321': '+5511987654321',
  }
  for (const [raw, phone] of Object.entries(cases)) assert.deepEqual(readPhone(raw), { phone }, raw)
  assert.equal(readPhone('98765-4321'), 'missing')
  assert.deepEqual(readPhone('98765-4321', '21'), { phone: '+5521987654321' })
  for (const raw of ['190', '0800 123 4567', '*144#', '']) assert.equal(readPhone(raw), null, raw)
})

test('greets with the first name only', () => {
  assert.equal(inviteFirstName('Amélia dos bolos'), 'Amélia')
  assert.equal(inviteFirstName('  🌸 Ana do mercado'), 'Ana')
  assert.equal(inviteFirstName('(Jorge) inquilino'), 'Jorge')
  assert.equal(inviteFirstName('123'), '')
})

test('reads an iPhone vCard: grouped numbers, folded photo, company only', async () => {
  const plan = await read(
    [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:dos bolos;Amélia;;;',
      'FN:Amélia dos bolos 🎂',
      'item1.TEL;type=pref:(11) 3456-7890',
      'TEL;type=CELL;type=VOICE:+55 11 98765-4321',
      'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQ',
      ' TEL:99999',
      'END:VCARD',
      'BEGIN:VCARD',
      'ORG:Mercado\\, do Zé;',
      'TEL:11 91111-2222',
      'END:VCARD',
      'BEGIN:VCARD',
      'FN:Sem número',
      'END:VCARD',
    ].join('\r\n'),
  )
  assert.deepEqual(plan.contacts, [
    { name: 'Amélia dos bolos', phone: '+5511987654321' },
    { name: 'Mercado, do Zé', phone: '+5511911112222' },
  ])
  assert.equal(plan.skipped, 1)
})

test('reads an old Android vCard in quoted-printable', () => {
  const [contact] = parseVcf(
    'BEGIN:VCARD\nVERSION:2.1\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;=4A=6F=C3=A3=6F=\n=20Silva;;;\nTEL;CELL:11987654321\nEND:VCARD',
  )
  assert.deepEqual(contact, { name: 'João Silva', phones: ['11987654321'] })
})

test('reads the Google CSV and one without titles', async () => {
  const google = await read(
    'First Name,Middle Name,Last Name,Phone 1 - Label,Phone 1 - Value,Notes\nAna,,do mercado,Mobile,"+55 11 91111-1111 ::: 11 3333-4444","oi, tudo"\nJorge,,inquilino,,98888-7777,\n',
  )
  assert.deepEqual(google.contacts, [{ name: 'Ana do mercado', phone: '+5511911111111' }])
  assert.equal(google.missingAreaCode, 1)
  assert.deepEqual(contactsFromRows(parseCsv('1;Bia;11 92222-2222\n2;Caio;11 93333-3333')), [
    { name: 'Bia', phones: ['11 92222-2222'] },
    { name: 'Caio', phones: ['11 93333-3333'] },
  ])
})

test('reads a CSV saved by Excel on Windows', async () => {
  const bytes = Buffer.from('Nome;Telefone\r\nAmélia;(11) 91234-5678\r\n', 'latin1')
  assert.deepEqual((await read(bytes)).contacts, [{ name: 'Amélia', phone: '+5511912345678' }])
})

test('reads xlsx: our own, and a compressed one with shared strings', async () => {
  const own = workbook([
    {
      name: 'Clientes',
      rows: [
        ['Minhas clientes'],
        ['Nome', 'E-mail', 'WhatsApp'],
        ['Bia & Cia', 'b@x.com', 11987654321],
      ],
    },
  ])
  assert.deepEqual(planContacts(await readContactsFile(own)).contacts, [
    { name: 'Bia & Cia', phone: '+5511987654321' },
  ])

  const files = {
    'xl/sharedStrings.xml':
      '<sst><si><t>Nome</t></si><si><t>Celular</t></si><si><r><t>Lia </t></r><r><t>Souza</t></r></si></sst>',
    'xl/worksheets/sheet1.xml':
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" s="1"/><c r="C3"><v>1.1987654321E10</v></c></row></sheetData></worksheet>',
  }
  const parts = []
  const central = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text))
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(8, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    parts.push(local, Buffer.from(name), data)
    central.push(entry, Buffer.from(name))
    offset += 30 + name.length + data.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(2, 10)
  end.writeUInt32LE(offset, 16)
  assert.deepEqual((await read(Buffer.concat([...parts, ...central, end]))).contacts, [
    { name: 'Lia Souza', phone: '+5511987654321' },
  ])
})

test('explains files it cannot read', async () => {
  const reason = (content) => readContactsFile(new Blob([content])).catch((error) => error.reason)
  assert.equal(await reason(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), 'old-excel')
  assert.equal(await reason('%PDF-1.7'), 'unknown')
  assert.equal(await reason(''), 'empty')
  assert.equal(await reason('só um texto qualquer'), 'empty')
})
