import { randomUUID } from 'node:crypto'
import { createHash } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { buildApp } from '../src/app.js'
import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import { marketingConfig } from '../src/modules/marketing/engine/config.js'
import type { MarketingStorage } from '../src/modules/marketing/engine/storage.js'
import { automaticVoucher } from '../src/modules/notifications/vouchers.js'
import { voucherNotices, winbackNotices } from '../src/modules/whatsapp/notices.js'
import { cloud } from '../src/modules/whatsapp/cloud.js'
import { TemplateUnavailable, type Channel } from '../src/modules/whatsapp/provider.js'

let db: PGlite
let connection: SqlConnection
let app: Awaited<ReturnType<typeof buildApp>>
const clinics = new Map<string, string>()
const identities = new Map<string, string>()
const clients = new Map<string, string>()
const files = new Map<string, Buffer>()

const storage: MarketingStorage = {
  ready: () => true,
  put: async (key, body) => void files.set(key, body),
  publish: async (key, body) => void files.set(`public:${key}`, body),
  get: async (key) => files.get(key)!,
  url: async (key) => `https://signed.example.com/${key}`,
  assemble: async (key, parts, _type, bytes) => {
    const whole = Buffer.concat(parts.map((part) => files.get(part) ?? Buffer.alloc(0)))
    if (whole.length !== bytes) throw new Error('incomplete')
    files.set(key, whole)
  },
  remove: async (keys) => keys.forEach((key) => files.delete(key)),
}
const pool = { connect: async () => ({ ...connection, release() {} }) }

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const result = await db.exec(sql)
      return { rows: result.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  for (const label of ['a', 'b']) {
    const identity = (
      await connection.query('SELECT * FROM luminix.resolve_staff_identity($1)', [`owner-${label}`])
    ).rows[0]!.identity_id
    const id = String(
      (
        await connection.query('SELECT * FROM luminix.bootstrap_owner_clinic($1::uuid, $2)', [
          identity,
          `Espaço ${label}`,
        ])
      ).rows[0]!.clinic_id,
    )
    await connection.query("UPDATE luminix.clinics SET status = 'active' WHERE id = $1", [id])
    clinics.set(label, id)
    identities.set(label, String(identity))
    await connection.query("SELECT set_config('luminix.clinic_id', $1, false)", [id])
    clients.set(
      label,
      String(
        (
          await connection.query(
            `INSERT INTO luminix.clinic_clients (clinic_id, display_name, contact_phone,
               contact_email, marketing_opt_in, marketing_opt_in_at, created_at)
             VALUES ($1, 'Bia Reis', '+5511988887777', 'bia@example.com', true, now(),
               now() - interval '90 days') RETURNING id`,
            [id],
          )
        ).rows[0]!.id,
      ),
    )
  }
  await connection.query("SELECT set_config('luminix.clinic_id', '', false)")
  await db.exec('SET ROLE luminix_api')
  app = await buildApp(
    {},
    {
      database: connection,
      tenantPool: pool,
      verifyToken: async (uid) => ({ uid }),
      marketing: { storage, config: marketingConfig({}) },
    },
  )
})

afterAll(async () => {
  await app?.close()
  await db?.close()
})

const as = (label: string) => ({ authorization: `Bearer owner-${label}` })
const path = (label: string, rest: string) => `/clinics/${clinics.get(label)}/${rest}`
const send = (method: 'PUT' | 'POST', label: string, rest: string, payload: object, who = label) =>
  app.inject({ method, url: path(label, rest), headers: as(who), payload })
const page = async (label: string) =>
  (await app.inject({ url: path(label, 'marketing'), headers: as(label) })).json()
const posts = async (label: string) =>
  (await app.inject({ url: path(label, 'marketing/posts'), headers: as(label) })).json().posts

describe('postagem planejada', () => {
  const postId = randomUUID()
  let videoId = ''
  const base = {
    title: 'Reels da semana',
    caption: 'Vem ver',
    scheduledOn: '2027-01-10',
    format: 'reels',
    status: 'planned',
  }

  it('uploads a video in parts and keeps it with the post, with notes', async () => {
    const created = await send('POST', 'a', 'marketing/videos', { mime: 'video/mp4', bytes: 6 })
    expect(created.statusCode).toBe(200)
    videoId = created.json().id
    const part = await app.inject({
      method: 'PUT',
      url: path('a', `marketing/videos/${videoId}/parts/0`),
      headers: { ...as('a'), 'content-type': 'application/octet-stream' },
      payload: Buffer.from('abcdef'),
    })
    expect(part.statusCode).toBe(200)
    expect((await send('POST', 'a', `marketing/videos/${videoId}/finish`, {})).statusCode).toBe(200)
    expect(files.get(`${clinics.get('a')}/marketing-videos/${videoId}/video`)?.toString()).toBe(
      'abcdef',
    )
    const saved = await send('PUT', 'a', `marketing/posts/${postId}`, {
      ...base,
      notes: 'Gravar na sexta',
      attachments: [{ kind: 'video', id: videoId }],
    })
    expect(saved.statusCode).toBe(200)
    const [post] = await posts('a')
    expect(post.notes).toBe('Gravar na sexta')
    expect(post.attachments).toEqual([
      expect.objectContaining({ kind: 'video', id: videoId, url: expect.any(String) }),
    ])
  })

  it('keeps notes and files when they are not sent ("Publiquei")', async () => {
    await send('PUT', 'a', `marketing/posts/${postId}`, { ...base, status: 'published' })
    const [post] = await posts('a')
    expect(post).toMatchObject({ status: 'published', notes: 'Gravar na sexta' })
    expect(post.attachments).toHaveLength(1)
  })

  it('never attaches or uploads to another space', async () => {
    const other = await send('PUT', 'b', `marketing/posts/${randomUUID()}`, {
      ...base,
      attachments: [{ kind: 'video', id: videoId }],
    })
    expect(other.statusCode).not.toBe(200)
    const intruder = await send(
      'POST',
      'a',
      'marketing/videos',
      { mime: 'video/mp4', bytes: 6 },
      'b',
    )
    expect(intruder.statusCode).toBeGreaterThanOrEqual(400)
  })

  it('deletes the video with the last post that used it', async () => {
    await send('POST', 'a', `marketing/posts/${postId}/remove`, {})
    expect(files.has(`${clinics.get('a')}/marketing-videos/${videoId}/video`)).toBe(false)
  })
})

describe('voucher automático', () => {
  const sent: string[] = []
  const channel = (): Channel => ({
    clinicId: clinics.get('a'),
    phones: [],
    open: true,
    send: async (message) => void sent.push(message.text),
  })

  it('saves the automation only for who may give discounts', async () => {
    const saved = await send('PUT', 'a', 'marketing/winback', {
      whatsapp: true,
      email: false,
      days: 60,
      voucher: { type: 'percent', value: 15, days: 20, note: 'Volta logo!' },
    })
    expect(saved.statusCode).toBe(200)
    expect((await page('a')).winbackAuto).toMatchObject({
      whatsapp: true,
      voucher: { type: 'percent', value: 15, days: 20 },
    })
    expect((await page('b')).winbackAuto).toMatchObject({ whatsapp: false, voucher: null })
  })

  it('issues one real voucher per client and shows the message as sent', async () => {
    const hour = Number(
      (
        await connection.query(
          "SELECT extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo') AS h",
        )
      ).rows[0]!.h,
    )
    const first = await automaticVoucher(pool, clinics.get('a')!, clients.get('a')!, 'winback')
    const again = await automaticVoucher(pool, clinics.get('a')!, clients.get('a')!, 'winback')
    expect(first).toMatchObject({ type: 'percent', value: 15 })
    expect(again).toEqual(first)
    const vouchers = (
      await app.inject({
        url: path('a', `clients/${clients.get('a')}/vouchers`),
        headers: as('a'),
      })
    ).json().vouchers
    expect(vouchers).toHaveLength(1)

    // The sweep only runs after 8h in Brasília.
    const notices = await winbackNotices(pool, channel(), clinics.get('a')!)
    expect(notices).toHaveLength(hour < 8 ? 0 : 1)
    for (const notice of notices) {
      const message = typeof notice.message === 'function' ? await notice.message() : notice.message
      expect(message.text).not.toContain('voucher')
      await notice.sent!()
      // The voucher is a second message, with the space's note.
      const [gift] = await voucherNotices(pool, channel(), clinics.get('a')!, identities.get('a')!)
      const inside = hour < 20
      expect(Boolean(gift)).toBe(inside)
      if (gift && typeof gift.message !== 'function') {
        expect(gift.message.text).toContain('15% de desconto')
        expect(gift.message.text).toContain('Volta logo!')
      }
      // Once on the send record it leaves the queue, so new ones are never stuck behind it.
      if (gift) {
        const reference = createHash('sha256')
          .update(JSON.stringify([clinics.get('a'), gift.key]))
          .digest('hex')
        await connection.query('SELECT luminix.claim_whatsapp_dispatch($1)', [reference])
        expect(
          await voucherNotices(pool, channel(), clinics.get('a')!, identities.get('a')!),
        ).toEqual([])
      }
      expect((await page('a')).sent).toEqual([
        expect.objectContaining({
          clientId: clients.get('a'),
          reason: 'winback',
          channel: 'whatsapp',
        }),
      ])
      expect(await winbackNotices(pool, channel(), clinics.get('a')!)).toHaveLength(0)
    }
  })

  it('gives nothing to a space that did not turn it on', async () => {
    expect(await automaticVoucher(pool, clinics.get('b')!, clients.get('b')!, 'winback')).toBeNull()
    expect(await automaticVoucher(pool, clinics.get('a')!, clients.get('b')!, 'winback')).toBeNull()
  })
})

describe('modelo ainda em análise na Meta', () => {
  it('tells a refused template apart and frees the message to be tried again', async () => {
    const official = cloud({
      WHATSAPP_CLOUD_TOKEN: 'token',
      WHATSAPP_CLOUD_PHONE_ID: '1',
      WHATSAPP_APP_SECRET: 'secret',
      WHATSAPP_VERIFY_TOKEN: 'verify-token-for-tests',
    })!.channelFor(randomUUID(), randomUUID())
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: { code: 132001 } }, { status: 404 })),
    )
    const message = { number: '5511988887777', text: 'oi', template: { name: 'x', params: [] } }
    await expect(official.send(message, 'ref')).rejects.toBeInstanceOf(TemplateUnavailable)
    vi.unstubAllGlobals()

    const reference = 'b'.repeat(64)
    const claim = async () =>
      (await connection.query('SELECT luminix.claim_whatsapp_dispatch($1) AS ok', [reference]))
        .rows[0]!.ok
    expect(await claim()).toBe(true)
    expect(await claim()).toBe(false)
    await connection.query('SELECT luminix.release_whatsapp_dispatch($1)', [reference])
    expect(await claim()).toBe(true)
    // What Meta accepted stays registered.
    await connection.query('SELECT luminix.accept_whatsapp_dispatch($1)', [reference])
    await connection.query('SELECT luminix.release_whatsapp_dispatch($1)', [reference])
    expect(await claim()).toBe(false)
    // Delivery reports arrive out of order: "read" is never undone, a failure always shows.
    await connection.query('SELECT luminix.note_whatsapp_message($1, $2)', [reference, 'wamid.A'])
    const report = (status: string, code = 0) =>
      connection.query('SELECT luminix.note_whatsapp_status($1, $2, $3)', ['wamid.A', status, code])
    const saved = async () =>
      (
        await db.query<{ status: string; error_code: number | null }>(
          'SELECT status, error_code FROM luminix.whatsapp_dispatches WHERE reference = $1',
          [reference],
        )
      ).rows[0]
    await report('read')
    await report('delivered')
    await db.exec('RESET ROLE')
    expect(await saved()).toEqual({ status: 'read', error_code: null })
    await report('failed', 131049)
    expect(await saved()).toEqual({ status: 'failed', error_code: 131049 })
  })
})
