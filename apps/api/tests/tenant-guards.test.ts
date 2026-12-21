import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyMigrations } from '../src/shared/database/migrations.js'

/**
 * Ratchet for tenant isolation inside the database. `luminix_api` only reads tables (with RLS);
 * every write goes through SECURITY DEFINER functions, which run with the owner's rights. A new
 * function that takes a clinic must check the caller itself, or be listed below with the reason
 * it is safe. The list may only shrink: adding to it needs a review of every caller.
 */
const trustedClinicArgument: Record<string, string> = {
  // Read-only answers about one clinic's configuration (no client data); also used by workers.
  clinic_access_state: 'read: subscription state',
  clinic_anamnesis_level: 'read: configuration',
  clinic_announcements: 'read: platform notices for that clinic',
  clinic_online_account: 'read: Stripe account id, used only by the client area with its scope',
  clinic_online_ready: 'read: configuration',
  clinic_requires_identity: 'read: configuration',
  clinic_suggested_anamnesis_level: 'read: configuration',
  client_change_deadline_minutes: 'read: policy',
  client_package_expired: 'read: package rule',
  deposit_share: 'read: arithmetic on the policy',
  gift_audience: 'read: configuration',
  gift_pix_ready: 'read: configuration',
  gifts_enabled: 'read: configuration',
  home_service_ids: 'read: configuration',
  marketing_check_budget: 'read: monthly budget',
  owner_whatsapp_muted: 'read: configuration (yes or no for the notice sender)',
  package_payment_options: 'read: configuration',
  service_requires_deposit: 'read: configuration',
  clinic_client_anamnesis_summary: 'read: called with the client scope or staff tenant only',
  authorize_staff_clinic: 'is the guard itself',
  // Writers called only inside an authorized staff transaction with tenant.clinicId.
  add_marketing_materials: 'staff route (marketing:manage)',
  archive_marketing_app_banner: 'staff route (marketing:manage)',
  create_marketing_campaign: 'staff route and the owner WhatsApp flow with its own clinic',
  decide_marketing_app_banner: 'staff route (marketing:manage)',
  delete_instagram_connection: 'staff route (marketing:manage)',
  drop_marketing_video: 'staff route (marketing:manage)',
  finish_marketing_video: 'staff route (marketing:manage)',
  hide_marketing_generation: 'staff route (marketing:manage)',
  link_marketing_app_banner: 'staff route (marketing:manage)',
  save_birthday_settings: 'staff route (marketing:manage)',
  save_instagram_connection: 'staff route (marketing:manage), after the signed OAuth state',
  save_marketing_composition: 'staff route (marketing:manage)',
  save_marketing_feedback: 'staff route (marketing:manage)',
  save_marketing_visual: 'staff route (marketing:manage)',
  save_whatsapp_enabled: 'staff route (marketing:manage)',
  staff_save_client_anamnesis: 'staff routes of the client record and the agenda',
  start_marketing_video: 'staff route (marketing:manage)',
  // Workers and webhooks: the clinic comes from a row already in the database or a signed event.
  apply_billing_event: 'Stripe webhook, signature verified; clinic from Stripe metadata',
  claim_instagram_publication: 'publish worker',
  finish_instagram_publication: 'publish worker',
  expire_deposit_holds: 'worker sweep and staff routes',
  finish_refund: 'refund worker, clinic from the claimed payment',
  issue_payment_link: 'WhatsApp notices and booking chat for a clinic already resolved',
  request_whatsapp_art: 'owner WhatsApp flow for her own clinic',
  add_whatsapp_photo: 'WhatsApp webhook (secret path / signature), clinic of the channel',
  save_whatsapp_chat: 'WhatsApp webhook, clinic of the channel',
  whatsapp_book_appointment: 'WhatsApp booking chat, clinic of the channel',
  whatsapp_client_record: 'WhatsApp booking chat, clinic of the channel',
  client_hold_for_online_payment: 'old overload kept for compatibility; delegates with checks',
}

const guard =
  /current_clinic_id\(\)|current_setting\(.luminix\.(clinic_id|identity_id)|authorize_staff_clinic|client_owns_record|client_identity\(|platform_require_admin/

let db: PGlite
type Fn = { proname: string; args: string; acl: string | null; prosrc: string; trigger: boolean }
let definers: Fn[]

beforeAll(async () => {
  db = new PGlite()
  await applyMigrations({
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const results = await db.exec(sql)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  })
  definers = (
    await db.query<Fn>(
      `SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args, p.proacl::text AS acl,
              p.prosrc, p.prorettype = 'trigger'::regtype AS trigger
         FROM pg_proc p
        WHERE p.pronamespace = 'luminix'::regnamespace AND p.prosecdef`,
    )
  ).rows
}, 60000)

afterAll(async () => {
  await db?.close()
})

describe('funções SECURITY DEFINER e isolamento entre espaços', () => {
  it('no definer function is executable by PUBLIC, except triggers', () => {
    const open = definers.filter(
      (fn) => !fn.trigger && (fn.acl === null || /(^|[{,])=X/.test(fn.acl)),
    )
    expect(open.map((fn) => `${fn.proname}(${fn.args})`)).toEqual([])
  })

  it('every API-callable function that takes a clinic checks the caller or is reviewed', () => {
    const unguarded = definers
      .filter(
        (fn) =>
          /luminix_api=X/.test(fn.acl ?? '') &&
          /\bp_clinic\b/.test(fn.args) &&
          !guard.test(fn.prosrc),
      )
      .map((fn) => fn.proname)
    const unreviewed = [...new Set(unguarded)].filter((name) => !(name in trustedClinicArgument))
    expect(unreviewed).toEqual([])
  })

  it('the reviewed list holds no stale names', () => {
    const names = new Set(definers.map((fn) => fn.proname))
    expect(Object.keys(trustedClinicArgument).filter((name) => !names.has(name))).toEqual([])
  })
})
