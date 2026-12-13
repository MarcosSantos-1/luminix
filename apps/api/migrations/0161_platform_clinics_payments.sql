-- Painel da Kommite: mostra se o espaço ligou o pagamento no app e a conta Stripe Connect.
-- Só leitura; substitui a função de 0158 com dois campos a mais.

CREATE OR REPLACE FUNCTION luminix.platform_clinics(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v jsonb;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  SELECT coalesce(jsonb_agg(row_data ORDER BY (row_data->>'createdAt') DESC), '[]'::jsonb) INTO v FROM (
    SELECT jsonb_build_object(
      'id', c.id, 'name', c.name, 'slug', c.slug, 'status', c.status, 'createdAt', c.created_at,
      'ownerName', p.owner_name, 'email', p.contact_email, 'phone', p.contact_phone,
      'whatsapp', p.whatsapp_phone, 'instagram', p.instagram,
      'logoKey', (SELECT coalesce(m.small_object_key, m.large_object_key) FROM luminix.media_assets m
                   WHERE m.clinic_id = c.id AND m.kind = 'clinic_logo' AND m.status = 'ready'
                   ORDER BY m.ready_at DESC NULLS LAST LIMIT 1),
      'onboardingStatus', d.status, 'onboardingStep', d.step, 'completedAt', d.completed_at,
      'onboardingUpdatedAt', d.last_activity_at, 'onboardingProgress', d.progress,
      'members', (SELECT count(*) FROM luminix.clinic_memberships m
                   WHERE m.clinic_id = c.id AND m.status = 'active'),
      'professionals', (SELECT count(*) FROM luminix.professionals pr WHERE pr.clinic_id = c.id),
      'services', (SELECT count(*) FROM luminix.services s2 WHERE s2.clinic_id = c.id),
      'lastSeenAt', (SELECT max(i.last_seen_at) FROM luminix.clinic_memberships m
                      JOIN luminix.identities i ON i.id = m.identity_id
                     WHERE m.clinic_id = c.id AND m.status = 'active'),
      'clients', (SELECT count(*) FROM luminix.clinic_clients cc WHERE cc.clinic_id = c.id),
      'clients30d', (SELECT count(*) FROM luminix.clinic_clients cc
                      WHERE cc.clinic_id = c.id AND cc.created_at > now() - interval '30 days'),
      'appointments', (SELECT count(*) FROM luminix.appointments a WHERE a.clinic_id = c.id),
      'appointments30d', (SELECT count(*) FROM luminix.appointments a
                           WHERE a.clinic_id = c.id AND a.created_at > now() - interval '30 days'),
      'lastAppointmentAt', (SELECT max(a.created_at) FROM luminix.appointments a WHERE a.clinic_id = c.id),
      'aiMonthUsd', (SELECT coalesce(sum(u.cost_usd), 0) FROM luminix.marketing_ai_usage u
                      WHERE u.clinic_id = c.id AND u.created_at >= date_trunc('month', now())),
      'aiMonthCount', (SELECT count(*) FROM luminix.marketing_ai_usage u
                        WHERE u.clinic_id = c.id AND u.created_at >= date_trunc('month', now())),
      'access', luminix.clinic_access_state(c.id),
      'complimentaryUntil', s.complimentary_until,
      'paidUntil', s.paid_until,
      'hasCardSubscription', s.stripe_subscription_id IS NOT NULL,
      'inAppPayments', (SELECT jsonb_build_object('acceptInApp', pp.accept_in_app,
          'providerStatus', pp.provider_status, 'packageMode', pp.package_payment_mode)
        FROM luminix.payment_preferences pp WHERE pp.clinic_id = c.id),
      'stripeConnect', (SELECT jsonb_build_object('connected', sc.account_id IS NOT NULL,
          'livemode', sc.livemode, 'connectedAt', sc.connected_at, 'startedAt', sc.creation_started_at)
        FROM luminix.stripe_connect_accounts sc WHERE sc.clinic_id = c.id
        ORDER BY sc.livemode DESC, sc.connected_at DESC NULLS LAST LIMIT 1)
    ) AS row_data
    FROM luminix.clinics c
    LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
    LEFT JOIN luminix.onboarding_drafts d ON d.clinic_id = c.id
    LEFT JOIN luminix.clinic_subscriptions s ON s.clinic_id = c.id
    WHERE c.status <> 'archived'
  ) rows;
  RETURN v;
END $$;

-- Conta Stripe conectada do espaço (só para o admin consultar o status na hora).
CREATE FUNCTION luminix.platform_stripe_account(p_identity uuid, p_clinic uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT account_id FROM luminix.stripe_connect_accounts
           WHERE clinic_id = p_clinic AND account_id IS NOT NULL
           ORDER BY livemode DESC, connected_at DESC LIMIT 1);
END $$;
REVOKE ALL ON FUNCTION luminix.platform_stripe_account(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_stripe_account(uuid, uuid) TO luminix_api;
