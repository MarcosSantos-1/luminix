import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyMigrations, type SqlConnection } from '../src/shared/database/migrations.js'
import { withClinicTransaction } from '../src/shared/tenant/clinic-transaction.js'

const ids = {
  a: '00000000-0000-4000-8000-000000000001',
  b: '00000000-0000-4000-8000-000000000002',
  user: '00000000-0000-4000-8000-000000000003',
  outsider: '00000000-0000-4000-8000-000000000004',
  roleA: '00000000-0000-4000-8000-000000000005',
  roleB: '00000000-0000-4000-8000-000000000006',
  memberA: '00000000-0000-4000-8000-000000000007',
  memberB: '00000000-0000-4000-8000-000000000008',
  professionalA: '00000000-0000-4000-8000-000000000009',
  professionalB: '00000000-0000-4000-8000-000000000010',
  occupationA: '00000000-0000-4000-8000-000000000011',
  occupationB: '00000000-0000-4000-8000-000000000012',
  serviceA: '00000000-0000-4000-8000-000000000013',
  serviceB: '00000000-0000-4000-8000-000000000014',
}
let db: PGlite
let connection: SqlConnection
const pool = { connect: async () => ({ ...connection, release: () => {} }) }

beforeAll(async () => {
  db = new PGlite()
  connection = {
    async query(sql, values) {
      if (values) return db.query(sql, values)
      const results = await db.exec(sql)
      return { rows: results.at(-1)?.rows ?? [] }
    },
  }
  await applyMigrations(connection)
  // Synthetic fixtures only, as the migration owner. Never connects to Neon.
  await db.exec(`
    INSERT INTO luminix.identities (id) VALUES ('${ids.user}'), ('${ids.outsider}');
    INSERT INTO luminix.clinics (id, name, slug, status) VALUES
      ('${ids.a}', 'Clínica A', 'clinica-a', 'active'), ('${ids.b}', 'Clínica B', 'clinica-b', 'active');
    INSERT INTO luminix.roles (id, clinic_id, name) VALUES
      ('${ids.roleA}', '${ids.a}', 'Gestora'), ('${ids.roleB}', '${ids.b}', 'Gestora');
    INSERT INTO luminix.role_permissions VALUES
      ('${ids.a}', '${ids.roleA}', 'service:manage'), ('${ids.b}', '${ids.roleB}', 'service:manage');
    INSERT INTO luminix.clinic_memberships (id, clinic_id, identity_id, role_id) VALUES
      ('${ids.memberA}', '${ids.a}', '${ids.user}', '${ids.roleA}'),
      ('${ids.memberB}', '${ids.b}', '${ids.user}', '${ids.roleB}');
    INSERT INTO luminix.professionals (id, clinic_id, membership_id, display_name) VALUES
      ('${ids.professionalA}', '${ids.a}', '${ids.memberA}', 'Profissional A'),
      ('${ids.professionalB}', '${ids.b}', '${ids.memberB}', 'Profissional B');
    INSERT INTO luminix.occupations (id, clinic_id, name) VALUES
      ('${ids.occupationA}', '${ids.a}', 'Estética'), ('${ids.occupationB}', '${ids.b}', 'Estética');
    INSERT INTO luminix.services (id, clinic_id, name, price_cents, duration_minutes) VALUES
      ('${ids.serviceA}', '${ids.a}', 'Serviço A', 12500, 60),
      ('${ids.serviceB}', '${ids.b}', 'Serviço B', 10000, 30);
    CREATE ROLE tenant_test NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA luminix TO tenant_test;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA luminix TO tenant_test;
    REVOKE ALL ON luminix.identities, luminix.client_profiles, luminix.permissions, luminix.audit_logs FROM tenant_test;
    GRANT SELECT (id, status) ON luminix.identities TO tenant_test;
    GRANT SELECT ON luminix.permissions, luminix.audit_logs TO tenant_test;
    GRANT EXECUTE ON FUNCTION luminix.authorize_staff_clinic(uuid, uuid, text), luminix.resolve_clinic_ref(text) TO tenant_test;
  `)
}, 30000)

afterAll(async () => {
  await db?.close()
})

async function rejected(sql: string, values: unknown[], code: string) {
  await expect(db.query(sql, values)).rejects.toMatchObject({ code })
}

async function asRuntime<T>(work: () => Promise<T>): Promise<T> {
  await db.exec('SET ROLE tenant_test')
  try {
    return await work()
  } finally {
    await db.exec('RESET ROLE')
  }
}

describe('versioned core migration', () => {
  it('rolls back the entire schema and ledger when migration application fails', async () => {
    const isolated = new PGlite()
    try {
      const failingConnection: SqlConnection = {
        async query(sql, values) {
          if (values) return isolated.query(sql, values)
          const results = await isolated.exec(sql)
          if (sql.includes('CREATE SCHEMA luminix;')) throw new Error('Simulated migration failure')
          return { rows: results.at(-1)?.rows ?? [] }
        },
      }
      await expect(applyMigrations(failingConnection)).rejects.toThrow(
        'Simulated migration failure',
      )
      const result = await isolated.query(
        "SELECT nspname FROM pg_namespace WHERE nspname IN ('luminix', 'luminix_migrations')",
      )
      expect(result.rows).toEqual([])
    } finally {
      await isolated.close()
    }
  })

  it('can be reapplied without duplicating schema or fixtures', async () => {
    await applyMigrations(connection)
    expect(
      (await db.query('SELECT name FROM luminix_migrations.applied ORDER BY name')).rows,
    ).toEqual([
      { name: '0001_multi_tenant_core.sql' },
      { name: '0002_owner_clinic_bootstrap.sql' },
      { name: '0003_staff_authorization_runtime.sql' },
      { name: '0004_onboarding.sql' },
      { name: '0005_onboarding_contact.sql' },
      { name: '0006_clients_and_scheduling.sql' },
      { name: '0007_full_onboarding.sql' },
      { name: '0008_onboarding_breaks.sql' },
      { name: '0009_onboarding_hours_payments_rules.sql' },
      { name: '0010_professional_service_audience.sql' },
      { name: '0011_clinic_public_code.sql' },
      { name: '0012_onboarding_v3_media.sql' },
      { name: '0013_schedule_details.sql' },
      { name: '0014_onboarding_snapshot.sql' },
      { name: '0015_clinic_theme.sql' },
      { name: '0016_stripe_connect.sql' },
      { name: '0017_onboarding_booking_rules.sql' },
      { name: '0018_attendance_retention_preferences.sql' },
      { name: '0019_deposit_preferences.sql' },
      { name: '0020_public_clinic_pages.sql' },
      { name: '0021_clinic_showcase.sql' },
      { name: '0022_public_service_photos.sql' },
      { name: '0023_initial_public_showcase.sql' },
      { name: '0024_settings_editing_and_public_slugs.sql' },
      { name: '0025_team_and_access.sql' },
      { name: '0026_media_library.sql' },
      { name: '0027_catalog_promotions_finance_inventory.sql' },
      { name: '0028_activity_inbox_and_search.sql' },
      { name: '0029_client_registry.sql' },
      { name: '0030_client_biological_sex.sql' },
      { name: '0031_appointment_reschedule.sql' },
      { name: '0032_promotion_custom_prices.sql' },
      { name: '0033_public_clinic_search.sql' },
      { name: '0034_client_accounts_and_booking.sql' },
      { name: '0035_anamnesis_levels.sql' },
      { name: '0036_client_photo_and_finance_bills.sql' },
      { name: '0037_account_and_client_account_photo.sql' },
      { name: '0038_inventory_photo_and_package.sql' },
      { name: '0039_smart_stock_and_checkin.sql' },
      { name: '0040_inventory_categories.sql' },
      { name: '0041_schedule_closures.sql' },
      { name: '0042_anamnesis_packages_rentals.sql' },
      { name: '0043_inventory_expiry.sql' },
      { name: '0044_professional_schedule_overrides.sql' },
      { name: '0045_service_professionals.sql' },
      { name: '0046_package_combos.sql' },
      { name: '0047_combo_sessions.sql' },
      { name: '0048_media_albums.sql' },
      { name: '0049_combo_supplies.sql' },
      { name: '0050_media_covers.sql' },
      { name: '0051_marketing_posts.sql' },
      { name: '0052_access_levels_and_options.sql' },
      { name: '0053_team_access_level.sql' },
      { name: '0054_delete_rented_equipment.sql' },
      { name: '0055_client_vouchers.sql' },
      { name: '0056_rental_calendar_and_staff_records.sql' },
      { name: '0057_schedule_change_cancellations.sql' },
      { name: '0058_rental_hours.sql' },
      { name: '0059_schedule_overrun_rule.sql' },
      { name: '0060_package_payments_and_service_vouchers.sql' },
      { name: '0061_agreed_appointment_price.sql' },
      { name: '0062_space_kind_and_evaluations.sql' },
      { name: '0063_pix_deposit.sql' },
      { name: '0064_onboarding_pix.sql' },
      { name: '0065_appointment_links.sql' },
      { name: '0066_appointment_link_cancel_and_logo.sql' },
      { name: '0067_clinic_subscriptions.sql' },
      { name: '0068_online_payments.sql' },
      { name: '0069_online_refunds.sql' },
      { name: '0070_connect_status_and_guide.sql' },
      { name: '0071_online_deposit.sql' },
      { name: '0072_client_confirm_presence.sql' },
      { name: '0073_book_packages.sql' },
      { name: '0074_staff_access_cards.sql' },
      { name: '0075_service_deposit_retention.sql' },
      { name: '0076_package_first_visit_payment.sql' },
      { name: '0077_team_compensation.sql' },
      { name: '0078_unified_team.sql' },
      { name: '0079_team_pay_and_anamnesis_settings.sql' },
      { name: '0080_push_notifications.sql' },
      { name: '0081_team_produced_package_sessions.sql' },
      { name: '0082_client_app_appearance.sql' },
      { name: '0083_hero_art_and_public_booking.sql' },
      { name: '0084_links_page_style.sql' },
      { name: '0085_site_layout_options.sql' },
      { name: '0086_public_packages_and_six_featured.sql' },
      { name: '0087_holiday_defaults.sql' },
      { name: '0088_marketing_brand_and_creatives.sql' },
      { name: '0089_holiday_closed_by_default.sql' },
      { name: '0090_client_profile_follows_edits.sql' },
      { name: '0091_refund_only_retries.sql' },
      { name: '0092_anamnesis_space_rules.sql' },
      { name: '0093_client_saved_cards.sql' },
      { name: '0094_luminix_subscription_bill.sql' },
      { name: '0095_home_service.sql' },
      { name: '0096_home_visit_approval_and_team.sql' },
      { name: '0097_home_approval_push_and_cancel_reason.sql' },
      { name: '0098_home_location_and_offer.sql' },
      { name: '0099_home_time_proposal.sql' },
      { name: '0100_first_steps_done.sql' },
      { name: '0101_client_account_deletion.sql' },
      { name: '0102_billing_paid_invoices.sql' },
      { name: '0103_billing_pix_after_free_days.sql' },
      { name: '0104_marketing_creative_engine.sql' },
      { name: '0105_marketing_app_banners.sql' },
      { name: '0106_package_gifts.sql' },
      { name: '0107_service_gifts.sql' },
      { name: '0108_links_site_default.sql' },
      { name: '0109_pix_deposit_confirmation_deadline.sql' },
      { name: '0110_gift_paid_push.sql' },
      { name: '0111_gift_usage.sql' },
      { name: '0112_client_invites.sql' },
      { name: '0113_service_gift_validity.sql' },
      { name: '0114_whatsapp_pilot.sql' },
      { name: '0115_package_validity_first_session.sql' },
      { name: '0116_space_cancel_refunds_all.sql' },
      { name: '0117_whatsapp_pauses.sql' },
      { name: '0118_pix_without_deadline_and_whatsapp_presence.sql' },
      { name: '0119_payment_links_and_whatsapp_consent.sql' },
      { name: '0120_whatsapp_booking_chat.sql' },
      { name: '0121_whatsapp_art_requests.sql' },
      { name: '0122_instagram_publishing.sql' },
      { name: '0123_finance_team_owners.sql' },
      { name: '0124_client_cpf_from_record.sql' },
      { name: '0125_media_purge.sql' },
      { name: '0126_marketing_banners_and_hidden_art.sql' },
      { name: '0127_birthday_greetings.sql' },
      { name: '0128_join_with_whatsapp_consent.sql' },
      { name: '0129_whatsapp_settings.sql' },
      { name: '0130_links_page_avatar.sql' },
      { name: '0131_marketing_planning_and_automatic_vouchers.sql' },
      { name: '0132_voucher_messages.sql' },
      { name: '0133_whatsapp_release_unsent.sql' },
      { name: '0134_onboarding_clinic_category.sql' },
      { name: '0135_pix_deposit_return_and_onboarding_payments.sql' },
      { name: '0136_links_site_without_highlights.sql' },
      { name: '0137_anamnesis_identity.sql' },
      { name: '0138_marketing_limit_per_creative.sql' },
      { name: '0139_client_voucher_redemption.sql' },
      { name: '0140_appointment_whatsapp_sent.sql' },
      { name: '0141_client_known_identity.sql' },
      { name: '0142_reconfirm_and_account_recovery.sql' },
      { name: '0143_confirmation_self_service.sql' },
      { name: '0144_not_me_only_warns.sql' },
      { name: '0145_marketing_banner_archive.sql' },
      { name: '0146_no_double_rental.sql' },
      { name: '0147_client_home_ten_services_and_colors.sql' },
      { name: '0148_activity_starts_empty.sql' },
      { name: '0149_space_category_separate.sql' },
      { name: '0150_whatsapp_default_on.sql' },
      { name: '0151_optional_luminix_bill.sql' },
      { name: '0152_space_identity.sql' },
      { name: '0153_service_audience_rule.sql' },
      { name: '0154_voucher_always_messaged.sql' },
      { name: '0155_whatsapp_delivery_status.sql' },
      { name: '0156_voucher_queue.sql' },
      { name: '0157_platform_admin.sql' },
      { name: '0158_platform_insights_goals.sql' },
      { name: '0159_platform_tables_rls.sql' },
      { name: '0160_platform_referrals_observability.sql' },
      { name: '0161_platform_clinics_payments.sql' },
      { name: '0162_platform_repeated_failures.sql' },
      { name: '0163_whatsapp_support_memory.sql' },
      { name: '0164_whatsapp_before_after.sql' },
      { name: '0165_whatsapp_handoff_alert.sql' },
      { name: '0166_whatsapp_photos_sent_at.sql' },
      { name: '0167_platform_member_access.sql' },
      { name: '0168_service_evaluation.sql' },
      { name: '0169_gift_direct_pix.sql' },
      { name: '0170_appointment_link_account.sql' },
      { name: '0171_appointment_link_record.sql' },
      { name: '0172_gifts_on_by_default.sql' },
      { name: '0173_gift_recipient_audience.sql' },
      { name: '0174_equipment_capacity.sql' },
      { name: '0175_deposit_dispute_push.sql' },
      { name: '0176_anamnesis_mirror.sql' },
      { name: '0177_staff_anamnesis_partial.sql' },
      { name: '0178_delete_service.sql' },
      { name: '0179_cancel_push_money.sql' },
      { name: '0180_cancel_push_reported_and_client_note.sql' },
      { name: '0181_set_service_deposit.sql' },
      { name: '0182_personalized_day_follows_space.sql' },
      { name: '0183_platform_remove_clinic.sql' },
      { name: '0184_platform_support_access.sql' },
      { name: '0185_maintenance_reminders.sql' },
      { name: '0186_home_only.sql' },
      { name: '0187_bootstrap_after_archived.sql' },
      { name: '0188_owner_whatsapp_preferences.sql' },
      { name: '0189_onboarding_home_fee.sql' },
      { name: '0190_estetica_avancada.sql' },
      { name: '0191_request_approval.sql' },
      { name: '0192_request_deposit_wording.sql' },
      { name: '0193_from_price_deposit_and_final.sql' },
      { name: '0194_catalog_descriptions.sql' },
      { name: '0195_search_listing.sql' },
      { name: '0196_marketing_revision_credits.sql' },
      { name: '0197_clinic_contacts.sql' },
      { name: '0198_platform_account_independent.sql' },
      { name: '0199_platform_growth.sql' },
      { name: '0200_announcement_dismissals.sql' },
    ])
  })

  it('claims a WhatsApp dispatch only once across independent calls', async () => {
    const key = 'a'.repeat(64)
    const claim = () => db.query('SELECT luminix.claim_whatsapp_dispatch($1) AS claimed', [key])
    expect((await claim()).rows).toEqual([{ claimed: true }])
    expect((await claim()).rows).toEqual([{ claimed: false }])
  })

  it('rejects modified migrations and rolls back the migration transaction', async () => {
    await db.exec("UPDATE luminix_migrations.applied SET checksum = 'invalid'")
    await expect(applyMigrations(connection)).rejects.toThrow('checksum changed')
    // Restore the real checksum without modifying the versioned file.
    const { createHash } = await import('node:crypto')
    const { readFile } = await import('node:fs/promises')
    const sql = await readFile(
      new URL('../migrations/0001_multi_tenant_core.sql', import.meta.url),
      'utf8',
    )
    await db.query('UPDATE luminix_migrations.applied SET checksum = $1', [
      createHash('sha256').update(sql).digest('hex'),
    ])
  })
})

describe('Clinic A × Clinic B foreign keys', () => {
  it('keeps one global client profile with independent local registrations and contacts', async () => {
    const profile = await db.query<{ id: string }>(
      'INSERT INTO luminix.client_profiles (identity_id) VALUES ($1) RETURNING id',
      [ids.outsider],
    )
    await db.query(
      "INSERT INTO luminix.clinic_clients (clinic_id, client_profile_id, display_name, contact_phone) VALUES ($1, $2, 'Cliente A', '+5511999990001'), ($3, $2, 'Cliente B', '+5511999990002')",
      [ids.a, profile.rows[0].id, ids.b],
    )
    await asRuntime(async () => {
      await withClinicTransaction(pool, ids.user, ids.a, 'service:manage', async (client) => {
        const result = await client.query(
          'SELECT display_name, contact_phone FROM luminix.clinic_clients',
        )
        expect(result.rows).toEqual([
          { display_name: 'Cliente A', contact_phone: '+5511999990001' },
        ])
      })
    })
    await rejected(
      "INSERT INTO luminix.clinic_clients (clinic_id, client_profile_id, display_name) VALUES ($1, $2, 'Duplicado')",
      [ids.a, profile.rows[0].id],
      '23505',
    )
    await db.query('UPDATE luminix.clinic_memberships SET status = $1 WHERE id = $2', [
      'revoked',
      ids.memberB,
    ])
    expect(
      (await db.query('SELECT * FROM luminix.clinic_clients WHERE clinic_id = $1', [ids.b])).rows,
    ).toHaveLength(1)
    await db.query('UPDATE luminix.clinic_memberships SET status = $1 WHERE id = $2', [
      'active',
      ids.memberB,
    ])
  })

  it.each([
    [
      'membership role',
      'INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id) VALUES ($1, $2, $3)',
      [ids.a, ids.outsider, ids.roleB],
    ],
    [
      'professional membership',
      "INSERT INTO luminix.professionals (clinic_id, membership_id, display_name) VALUES ($1, $2, 'Cross tenant')",
      [ids.a, ids.memberB],
    ],
    [
      'professional occupation',
      'INSERT INTO luminix.professional_occupations VALUES ($1, $2, $3)',
      [ids.a, ids.professionalA, ids.occupationB],
    ],
    [
      'occupation professional',
      'INSERT INTO luminix.professional_occupations VALUES ($1, $2, $3)',
      [ids.a, ids.professionalB, ids.occupationA],
    ],
    [
      'professional service',
      'INSERT INTO luminix.professional_services (clinic_id, professional_id, service_id) VALUES ($1, $2, $3)',
      [ids.a, ids.professionalA, ids.serviceB],
    ],
    [
      'service professional',
      'INSERT INTO luminix.professional_services (clinic_id, professional_id, service_id) VALUES ($1, $2, $3)',
      [ids.a, ids.professionalB, ids.serviceA],
    ],
    [
      'role permission',
      'INSERT INTO luminix.role_permissions VALUES ($1, $2, $3)',
      [ids.a, ids.roleB, 'client:read'],
    ],
    [
      'draft author',
      'INSERT INTO luminix.onboarding_drafts (clinic_id, created_by_membership_id) VALUES ($1, $2)',
      [ids.a, ids.memberB],
    ],
  ])('rejects foreign-clinic %s even with owner privileges', async (_name, sql, values) => {
    await rejected(sql, values, '23503')
  })

  it('accepts same-clinic relationships', async () => {
    await db.query(
      'INSERT INTO luminix.professional_services (clinic_id, professional_id, service_id) VALUES ($1, $2, $3)',
      [ids.a, ids.professionalA, ids.serviceA],
    )
    await db.query('INSERT INTO luminix.professional_occupations VALUES ($1, $2, $3)', [
      ids.a,
      ids.professionalA,
      ids.occupationA,
    ])
  })

  it('does not allow moving an unreferenced entity to another clinic', async () => {
    const result = await db.query<{ id: string }>(
      "INSERT INTO luminix.occupations (clinic_id, name) VALUES ($1, 'Imutável') RETURNING id",
      [ids.a],
    )
    await rejected(
      'UPDATE luminix.occupations SET clinic_id = $1 WHERE id = $2',
      [ids.b, result.rows[0].id],
      '23514',
    )
  })
})

describe('authorized database scope', () => {
  it('isolates retention overrides, enforces their bounds and audits changes', async () => {
    await rejected(
      'UPDATE luminix.services SET late_change_retention_percent = 101 WHERE id = $1',
      [ids.serviceA],
      '23514',
    )
    await rejected(
      'UPDATE luminix.services SET no_show_retention_percent = -1 WHERE id = $1',
      [ids.serviceA],
      '23514',
    )
    await asRuntime(async () => {
      await withClinicTransaction(pool, ids.user, ids.a, 'service:manage', async (client) => {
        expect(
          (
            await client.query(
              'UPDATE luminix.services SET late_change_retention_percent = 25 WHERE id = $1 RETURNING id',
              [ids.serviceB],
            )
          ).rows,
        ).toEqual([])
        await client.query(
          'UPDATE luminix.services SET late_change_retention_percent = 25, no_show_retention_percent = 0 WHERE id = $1',
          [ids.serviceA],
        )
        const audit = await client.query(
          `SELECT actor_identity_id FROM luminix.audit_logs
           WHERE clinic_id = $1 AND entity_table = 'services' AND entity_key->>'id' = $2 AND action = 'UPDATE'`,
          [ids.a, ids.serviceA],
        )
        expect(audit.rows.length).toBeGreaterThan(0)
        expect(audit.rows[0].actor_identity_id).toBe(ids.user)
      })
    })
    expect(
      (
        await db.query<{ late_change_retention_percent: number | null }>(
          'SELECT late_change_retention_percent FROM luminix.services WHERE id = $1',
          [ids.serviceB],
        )
      ).rows[0].late_change_retention_percent,
    ).toBeNull()
  })

  it('discards a connection if rollback fails, preserving the original denial', async () => {
    let discarded: boolean | undefined
    const brokenPool = {
      async connect() {
        return {
          async query(sql: string) {
            if (sql === 'ROLLBACK') throw new Error('Disconnected during rollback')
            return { rows: [] }
          },
          release(discard?: boolean) {
            discarded = discard
          },
        }
      },
    }
    await expect(
      withClinicTransaction(
        brokenPool,
        ids.user,
        ids.a,
        'service:manage',
        async () => 'unexpected',
      ),
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(discarded).toBe(true)
  })

  it('enforces RLS on every tenant table and FORCE on the owner as well', async () => {
    const tables = await db.query<{
      relname: string
      relrowsecurity: boolean
      relforcerowsecurity: boolean
    }>(
      "SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relnamespace = 'luminix'::regnamespace AND relkind = 'r' AND relname NOT IN ('identities', 'client_profiles', 'permissions')",
    )
    expect(tables.rows).toEqual(
      expect.arrayContaining([expect.objectContaining({ relname: 'finance_team_payments' })]),
    )
    expect(tables.rows.every((row) => row.relrowsecurity && row.relforcerowsecurity)).toBe(true)
  })

  it('fails closed without clinic context, including writes', async () => {
    await asRuntime(async () => {
      expect((await db.query('SELECT * FROM luminix.services')).rows).toEqual([])
      await rejected(
        "INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes) VALUES ($1, 'Denied', 0, 1)",
        [ids.a],
        '42501',
      )
    })
  })

  it('derives context from a membership and hides valid IDs of another clinic', async () => {
    await asRuntime(async () => {
      await withClinicTransaction(
        pool,
        ids.user,
        ids.a,
        'service:manage',
        async (client, tenant) => {
          expect(tenant).toMatchObject({
            clinicId: ids.a,
            membershipId: ids.memberA,
            userId: ids.user,
          })
          expect(
            (await client.query('SELECT * FROM luminix.services WHERE id = $1', [ids.serviceB]))
              .rows,
          ).toEqual([])
          expect(
            (
              await client.query(
                'UPDATE luminix.services SET price_cents = 1 WHERE id = $1 RETURNING id',
                [ids.serviceB],
              )
            ).rows,
          ).toEqual([])
          expect((await client.query('SELECT * FROM luminix.services')).rows).toHaveLength(1)
        },
      )
      expect((await db.query('SELECT * FROM luminix.services')).rows).toEqual([])
    })
  })

  it('rejects inserting a B-owned resource inside an authorized A transaction', async () => {
    await asRuntime(async () => {
      await expect(
        withClinicTransaction(pool, ids.user, ids.a, 'service:manage', async (client) => {
          await client.query(
            "INSERT INTO luminix.services (clinic_id, name, price_cents, duration_minutes) VALUES ($1, 'Denied B', 100, 30)",
            [ids.b],
          )
        }),
      ).rejects.toMatchObject({ code: '42501' })
      expect((await db.query('SELECT * FROM luminix.services')).rows).toEqual([])
    })
  })

  it('allows a multi-clinic user to switch only with a fresh authorized membership', async () => {
    await asRuntime(async () => {
      for (const clinic of [ids.a, ids.b, ids.a]) {
        await withClinicTransaction(
          pool,
          ids.user,
          clinic,
          'service:manage',
          async (client, tenant) => {
            expect(tenant.clinicId).toBe(clinic)
            const rows = (await client.query('SELECT clinic_id FROM luminix.services')).rows
            expect(rows.every((row) => row.clinic_id === clinic)).toBe(true)
          },
        )
      }
    })
  })

  it('rejects outsiders and missing permission before executing domain work', async () => {
    await asRuntime(async () => {
      const work = async () => {
        throw new Error('Domain work must not execute')
      }
      await expect(
        withClinicTransaction(pool, ids.outsider, ids.b, 'service:manage', work),
      ).rejects.toMatchObject({ statusCode: 403 })
      await expect(
        withClinicTransaction(pool, ids.user, ids.a, 'team:manage', work),
      ).rejects.toMatchObject({ statusCode: 403 })
      await expect(
        withClinicTransaction(pool, ids.user, 'malformed-clinic', 'service:manage', work),
      ).rejects.toMatchObject({ statusCode: 403 })
    })
  })

  it('revocation, identity disablement and clinic suspension deny subsequent access', async () => {
    for (const [table, column, id, status, restore] of [
      ['clinic_memberships', 'id', ids.memberA, 'revoked', 'active'],
      ['identities', 'id', ids.user, 'disabled', 'active'],
      ['clinics', 'id', ids.a, 'suspended', 'active'],
    ]) {
      await db.query(`UPDATE luminix.${table} SET status = $1 WHERE ${column} = $2`, [status, id])
      try {
        await asRuntime(async () => {
          await expect(
            withClinicTransaction(
              pool,
              ids.user,
              ids.a,
              'service:manage',
              async () => 'unexpected',
            ),
          ).rejects.toMatchObject({ statusCode: 403 })
        })
      } finally {
        await db.query(`UPDATE luminix.${table} SET status = $1 WHERE ${column} = $2`, [
          restore,
          id,
        ])
      }
    }
  })

  it('permission removal immediately denies the next operation', async () => {
    await db.query('DELETE FROM luminix.role_permissions WHERE clinic_id = $1', [ids.a])
    try {
      await asRuntime(async () => {
        await expect(
          withClinicTransaction(pool, ids.user, ids.a, 'service:manage', async () => 'unexpected'),
        ).rejects.toMatchObject({ statusCode: 403 })
      })
    } finally {
      await db.query('INSERT INTO luminix.role_permissions VALUES ($1, $2, $3)', [
        ids.a,
        ids.roleA,
        'service:manage',
      ])
    }
  })

  it('runtime cannot read global client profiles or change identities', async () => {
    await asRuntime(async () => {
      await rejected('SELECT * FROM luminix.client_profiles', [], '42501')
      await rejected(
        'UPDATE luminix.identities SET status = $1 WHERE id = $2',
        ['disabled', ids.user],
        '42501',
      )
    })
  })
})

describe('prices and transactional audit', () => {
  it.each([
    [-1, 'BRL', 30, '23514'],
    ['12.50', 'BRL', 30, '22P02'],
    [2147483648, 'BRL', 30, '22003'],
    [100, 'USD', 30, '23514'],
    [100, 'BRL', 0, '23514'],
    [null, 'BRL', 30, '23502'],
  ])(
    'rejects invalid price/currency/duration (%s, %s, %s)',
    async (price, currency, duration, code) => {
      await rejected(
        "INSERT INTO luminix.services (clinic_id, name, price_cents, currency, duration_minutes) VALUES ($1, 'Inválido', $2, $3, $4)",
        [ids.a, price, currency, duration],
        code,
      )
    },
  )

  it('audits price changes with the authorized actor, without sensitive values', async () => {
    await asRuntime(async () => {
      await withClinicTransaction(pool, ids.user, ids.a, 'service:manage', async (client) => {
        await client.query('UPDATE luminix.services SET price_cents = $1 WHERE id = $2', [
          13000,
          ids.serviceA,
        ])
      })
    })
    const result = await db.query<{
      actor_identity_id: string
      changed_fields: string[]
      entity_key: unknown
    }>(
      "SELECT * FROM luminix.audit_logs WHERE entity_table = 'services' AND action = 'UPDATE' AND clinic_id = $1 ORDER BY created_at DESC LIMIT 1",
      [ids.a],
    )
    expect(result.rows[0].actor_identity_id).toBe(ids.user)
    expect(result.rows[0].changed_fields).toEqual(['price_cents'])
    expect(result.rows[0].entity_key).toEqual({ id: ids.serviceA, clinic_id: ids.a })
  })

  it('rolls back both business changes and audit, and clears transaction scope', async () => {
    const before = (await db.query('SELECT * FROM luminix.audit_logs')).rows.length
    await asRuntime(async () => {
      await expect(
        withClinicTransaction(pool, ids.user, ids.a, 'service:manage', async (client) => {
          await client.query('UPDATE luminix.services SET price_cents = 999 WHERE id = $1', [
            ids.serviceA,
          ])
          throw new Error('Simulated failure')
        }),
      ).rejects.toThrow('Simulated failure')
      expect((await db.query('SELECT * FROM luminix.services')).rows).toEqual([])
    })
    expect((await db.query('SELECT * FROM luminix.audit_logs')).rows).toHaveLength(before)
    expect(
      (await db.query('SELECT price_cents FROM luminix.services WHERE id = $1', [ids.serviceA]))
        .rows[0],
    ).toEqual({ price_cents: 13000 })
  })

  it('prevents audit editing, deletion, truncation and direct runtime insertion', async () => {
    await rejected('UPDATE luminix.audit_logs SET action = $1', ['DELETE'], '42501')
    await rejected('DELETE FROM luminix.audit_logs', [], '42501')
    await expect(db.exec('TRUNCATE luminix.audit_logs')).rejects.toMatchObject({ code: '42501' })
    await asRuntime(async () => {
      await rejected(
        "INSERT INTO luminix.audit_logs (clinic_id, database_actor, entity_table, entity_key, action, changed_fields) VALUES ($1, 'forged', 'services', '{}', 'INSERT', '{}')",
        [ids.a],
        '42501',
      )
    })
  })
})
