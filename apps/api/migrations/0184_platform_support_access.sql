-- Painel da Kommite: acesso de suporte. A identidade do admin da plataforma entra no espaço como
-- 'owner' marcado com support = true, para abrir o onboarding e os editores do app admin pelas
-- mesmas rotas do gestor. O vínculo some das listas de equipe, da contagem de acessos, do
-- "último acesso" e da lista de acessos do painel. Pode ser encerrado a qualquer hora.
ALTER TABLE luminix.clinic_memberships ADD COLUMN support boolean NOT NULL DEFAULT false;

-- Dá (p_grant) ou tira o acesso de suporte. Quem já é membro de verdade não é alterado.
CREATE FUNCTION luminix.platform_support_access(p_identity uuid, p_clinic uuid, p_grant boolean)
RETURNS TABLE (clinic_id uuid, code text, status text, name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_role uuid; v_member luminix.clinic_memberships%ROWTYPE;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  PERFORM 1 FROM luminix.clinics c WHERE c.id = p_clinic AND c.status IN ('draft', 'active');
  IF NOT FOUND THEN RAISE EXCEPTION 'Clinic not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_member FROM luminix.clinic_memberships m
   WHERE m.clinic_id = p_clinic AND m.identity_id = p_identity;
  IF p_grant THEN
    IF NOT FOUND THEN
      SELECT r.id INTO v_role FROM luminix.roles r WHERE r.clinic_id = p_clinic AND r.name = 'owner';
      IF v_role IS NULL THEN RAISE EXCEPTION 'Clinic not found' USING ERRCODE = 'P0002'; END IF;
      INSERT INTO luminix.clinic_memberships (clinic_id, identity_id, role_id, status, display_name, support)
        VALUES (p_clinic, p_identity, v_role, 'active', 'Suporte Kommite', true);
    ELSIF v_member.support AND v_member.status <> 'active' THEN
      UPDATE luminix.clinic_memberships SET status = 'active' WHERE id = v_member.id;
    END IF;
  ELSIF FOUND AND v_member.support THEN
    UPDATE luminix.clinic_memberships SET status = 'revoked' WHERE id = v_member.id;
  END IF;
  RETURN QUERY SELECT c.id, c.share_code, c.status, c.name FROM luminix.clinics c WHERE c.id = p_clinic;
END $$;
REVOKE ALL ON FUNCTION luminix.platform_support_access(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_support_access(uuid, uuid, boolean) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.list_staff_members(p_clinic uuid)
RETURNS TABLE (membership_id uuid, display_name text, contact_email text, role_name text,
  status text, firebase_uid text, is_self boolean, professional_id uuid,
  invited_at timestamptz, created_at timestamptz, photo_data text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_self uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT a.membership_id INTO v_self FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'team:manage') a;
  RETURN QUERY
    SELECT m.id, m.display_name, m.contact_email, r.name, m.status, i.firebase_uid,
      m.id = v_self, p.id, m.invited_at, m.created_at, m.photo_data
    FROM luminix.clinic_memberships m
    JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
    JOIN luminix.identities i ON i.id = m.identity_id
    LEFT JOIN luminix.professionals p ON p.clinic_id = m.clinic_id AND p.membership_id = m.id
      AND p.status = 'active'
    WHERE m.clinic_id = p_clinic AND NOT m.support
    ORDER BY (r.name = 'owner') DESC, m.status, coalesce(m.display_name, ''), m.created_at
    LIMIT 200;
END $$;
REVOKE ALL ON FUNCTION luminix.list_staff_members(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.list_staff_members(uuid) TO luminix_api;
CREATE OR REPLACE FUNCTION luminix.finance_team_owners(p_clinic uuid)
RETURNS TABLE (id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  RETURN QUERY
  WITH owners AS (
    SELECT m.id FROM luminix.clinic_memberships m
      JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
     WHERE m.clinic_id = p_clinic AND r.name = 'owner' AND NOT m.support
  )
  SELECT o.id FROM owners o
  UNION
  SELECT p.id FROM luminix.professionals p
   WHERE p.clinic_id = p_clinic AND p.membership_id IN (SELECT o.id FROM owners o);
END $$;

CREATE OR REPLACE FUNCTION luminix.platform_clinic_members(p_identity uuid, p_clinic uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'uid', i.firebase_uid, 'name', m.display_name, 'contactEmail', m.contact_email,
      'role', r.name, 'status', m.status, 'identityStatus', i.status,
      'lastSeenAt', i.last_seen_at, 'createdAt', m.created_at,
      'spaces', (SELECT count(*) FROM luminix.clinic_memberships o
                  WHERE o.identity_id = m.identity_id AND o.status = 'active'))
      ORDER BY (r.name = 'owner') DESC, m.status, coalesce(m.display_name, ''), m.created_at), '[]'::jsonb)
    FROM luminix.clinic_memberships m
    JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
    JOIN luminix.identities i ON i.id = m.identity_id
    WHERE m.clinic_id = p_clinic AND m.status = 'active' AND NOT m.support
  );
END $$;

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
                   WHERE m.clinic_id = c.id AND m.status = 'active' AND NOT m.support),
      'professionals', (SELECT count(*) FROM luminix.professionals pr WHERE pr.clinic_id = c.id),
      'services', (SELECT count(*) FROM luminix.services s2 WHERE s2.clinic_id = c.id),
      'lastSeenAt', (SELECT max(i.last_seen_at) FROM luminix.clinic_memberships m
                      JOIN luminix.identities i ON i.id = m.identity_id
                     WHERE m.clinic_id = c.id AND m.status = 'active' AND NOT m.support),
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
