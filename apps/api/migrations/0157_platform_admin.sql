-- Painel interno da Kommite (empresa dona do Luminix). Só administradores da plataforma, por
-- identidade, veem dados de todos os espaços. Toda função confere o administrador aqui no banco,
-- além da API: um erro na API sozinho não abre acesso entre espaços.

CREATE TABLE luminix.platform_admins (
  identity_id uuid PRIMARY KEY REFERENCES luminix.identities(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON luminix.platform_admins FROM PUBLIC, luminix_api;

-- Dono do Luminix (conta do Studio Osíris).
INSERT INTO luminix.platform_admins (identity_id)
SELECT id FROM luminix.identities WHERE firebase_uid = 'pFKf2323lpRZ8Q3IoULxeEpESI63'
ON CONFLICT DO NOTHING;

-- Último acesso da equipe (gravado no máximo a cada 15 minutos por identidade).
ALTER TABLE luminix.identities ADD COLUMN last_seen_at timestamptz;

CREATE FUNCTION luminix.touch_identity_seen(p_identity uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE luminix.identities SET last_seen_at = now()
   WHERE id = p_identity AND (last_seen_at IS NULL OR last_seen_at < now() - interval '15 minutes')
$$;

-- Batida do worker (e de cada processo) para o painel saber se os temporizadores estão vivos.
CREATE TABLE luminix.platform_heartbeats (
  name text PRIMARY KEY CHECK (length(name) BETWEEN 1 AND 80),
  beat_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON luminix.platform_heartbeats FROM PUBLIC, luminix_api;

CREATE FUNCTION luminix.platform_heartbeat(p_name text, p_started timestamptz)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO luminix.platform_heartbeats (name, beat_at, started_at)
  VALUES (left(p_name, 80), now(), p_started)
  ON CONFLICT (name) DO UPDATE SET beat_at = now(), started_at = EXCLUDED.started_at
$$;

-- Avisos da tela de início do Luminix (todos os espaços ou um só).
CREATE TABLE luminix.platform_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  tone text NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'success', 'warning')),
  clinic_id uuid REFERENCES luminix.clinics(id),
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES luminix.identities(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
REVOKE ALL ON luminix.platform_announcements FROM PUBLIC, luminix_api;

CREATE FUNCTION luminix.platform_is_admin(p_identity uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM luminix.platform_admins a
    JOIN luminix.identities i ON i.id = a.identity_id AND i.status = 'active'
    WHERE a.identity_id = p_identity)
$$;

CREATE FUNCTION luminix.platform_require_admin(p_identity uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.platform_is_admin(p_identity) THEN
    RAISE EXCEPTION 'Platform admin required' USING ERRCODE = '42501';
  END IF;
END $$;

-- Funil de cada espaço.
CREATE FUNCTION luminix.platform_clinics(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v jsonb;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  SELECT coalesce(jsonb_agg(row_data ORDER BY (row_data->>'createdAt') DESC), '[]'::jsonb) INTO v FROM (
    SELECT jsonb_build_object(
      'id', c.id, 'name', c.name, 'slug', c.slug, 'status', c.status, 'createdAt', c.created_at,
      'ownerName', p.owner_name, 'email', p.contact_email, 'phone', p.contact_phone,
      'onboardingStatus', d.status, 'onboardingStep', d.step, 'completedAt', d.completed_at,
      'members', (SELECT count(*) FROM luminix.clinic_memberships m
                   WHERE m.clinic_id = c.id AND m.status = 'active'),
      'lastSeenAt', (SELECT max(i.last_seen_at) FROM luminix.clinic_memberships m
                      JOIN luminix.identities i ON i.id = m.identity_id
                     WHERE m.clinic_id = c.id AND m.status = 'active'),
      'clients', (SELECT count(*) FROM luminix.clinic_clients cc WHERE cc.clinic_id = c.id),
      'appointments30d', (SELECT count(*) FROM luminix.appointments a
                           WHERE a.clinic_id = c.id AND a.created_at > now() - interval '30 days'),
      'lastAppointmentAt', (SELECT max(a.created_at) FROM luminix.appointments a WHERE a.clinic_id = c.id),
      'access', luminix.clinic_access_state(c.id),
      'complimentaryUntil', s.complimentary_until,
      'hasCardSubscription', s.stripe_subscription_id IS NOT NULL
    ) AS row_data
    FROM luminix.clinics c
    LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
    LEFT JOIN luminix.onboarding_drafts d ON d.clinic_id = c.id
    LEFT JOIN luminix.clinic_subscriptions s ON s.clinic_id = c.id
    WHERE c.status <> 'archived'
  ) rows;
  RETURN v;
END $$;

-- Números do painel: cadastros, acessos e demanda por dia (30 dias), e batidas dos processos.
CREATE FUNCTION luminix.platform_overview(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN jsonb_build_object(
    'now', now(),
    'identities', (SELECT count(*) FROM luminix.identities WHERE status = 'active'),
    'seen24h', (SELECT count(*) FROM luminix.identities WHERE last_seen_at > now() - interval '1 day'),
    'seen7d', (SELECT count(*) FROM luminix.identities WHERE last_seen_at > now() - interval '7 days'),
    'clientProfiles', (SELECT count(*) FROM luminix.client_profiles),
    'days', (SELECT jsonb_agg(jsonb_build_object(
        'day', d::date,
        'signups', (SELECT count(*) FROM luminix.clinics c
                     WHERE c.created_at >= d AND c.created_at < d + interval '1 day'),
        'identities', (SELECT count(*) FROM luminix.identities i
                        WHERE i.created_at >= d AND i.created_at < d + interval '1 day'),
        'appointments', (SELECT count(*) FROM luminix.appointments a
                          WHERE a.created_at >= d AND a.created_at < d + interval '1 day')
      ) ORDER BY d)
      FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()),
                           interval '1 day') d),
    'heartbeats', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'name', name, 'beatAt', beat_at, 'startedAt', started_at) ORDER BY name), '[]'::jsonb)
      FROM luminix.platform_heartbeats)
  );
END $$;

-- Isenção (cortesia) de um espaço; NULL tira. Fica no histórico de auditoria com o autor.
CREATE FUNCTION luminix.platform_set_complimentary(p_identity uuid, p_clinic uuid, p_until timestamptz)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF NOT EXISTS (SELECT 1 FROM luminix.clinics WHERE id = p_clinic) THEN
    RAISE EXCEPTION 'Clinic not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM set_config('luminix.identity_id', p_identity::text, true);
  INSERT INTO luminix.clinic_subscriptions (clinic_id, complimentary_until)
  VALUES (p_clinic, p_until)
  ON CONFLICT (clinic_id) DO UPDATE SET complimentary_until = EXCLUDED.complimentary_until,
    updated_at = now();
  RETURN luminix.clinic_access_state(p_clinic);
END $$;

CREATE FUNCTION luminix.platform_announcements_list(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'title', a.title, 'body', a.body, 'tone', a.tone, 'clinicId', a.clinic_id,
      'clinicName', c.name, 'startsAt', a.starts_at, 'endsAt', a.ends_at, 'active', a.active,
      'createdAt', a.created_at) ORDER BY a.created_at DESC), '[]'::jsonb)
    FROM luminix.platform_announcements a LEFT JOIN luminix.clinics c ON c.id = a.clinic_id);
END $$;

CREATE FUNCTION luminix.platform_announcement_save(p_identity uuid, p_id uuid, p_title text,
  p_body text, p_tone text, p_clinic uuid, p_starts timestamptz, p_ends timestamptz, p_active boolean)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_announcements
      (title, body, tone, clinic_id, starts_at, ends_at, active, created_by)
    VALUES (p_title, p_body, p_tone, p_clinic, coalesce(p_starts, now()), p_ends, p_active, p_identity)
    RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_announcements SET title = p_title, body = p_body, tone = p_tone,
      clinic_id = p_clinic, starts_at = coalesce(p_starts, starts_at), ends_at = p_ends,
      active = p_active
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Announcement not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION luminix.platform_announcement_delete(p_identity uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  DELETE FROM luminix.platform_announcements WHERE id = p_id;
END $$;

-- O que a tela de início de um espaço mostra (ativos, na janela, para todos ou para ele).
CREATE FUNCTION luminix.clinic_announcements(p_clinic uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'body', body,
    'tone', tone) ORDER BY starts_at DESC), '[]'::jsonb)
    FROM luminix.platform_announcements
   WHERE active AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
     AND (clinic_id IS NULL OR clinic_id = p_clinic)
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'touch_identity_seen(uuid)', 'platform_heartbeat(text, timestamptz)', 'platform_is_admin(uuid)',
    'platform_require_admin(uuid)', 'platform_clinics(uuid)', 'platform_overview(uuid)',
    'platform_set_complimentary(uuid, uuid, timestamptz)', 'platform_announcements_list(uuid)',
    'platform_announcement_save(uuid, uuid, text, text, text, uuid, timestamptz, timestamptz, boolean)',
    'platform_announcement_delete(uuid, uuid)', 'clinic_announcements(uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION luminix.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION luminix.%s TO luminix_api', f);
  END LOOP;
END $$;
