-- Painel da Kommite, parte 2: panorama completo dos espaços, metas com e-mail, alertas de saúde
-- e uma caixa de sugestões, feedbacks e tarefas. Toda leitura/escrita confere o administrador.

-- Configuração do painel (e-mail que recebe metas e alertas).
CREATE TABLE luminix.platform_settings (
  key text PRIMARY KEY CHECK (key IN ('alert_email')),
  value text NOT NULL CHECK (length(value) BETWEEN 1 AND 320),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON luminix.platform_settings FROM PUBLIC, luminix_api;

-- Metas: cada uma manda um e-mail uma única vez quando a métrica chega no alvo.
CREATE TABLE luminix.platform_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  metric text NOT NULL CHECK (metric IN ('active_non_exempt', 'paying', 'spaces', 'clients', 'appointments_month')),
  target integer NOT NULL CHECK (target > 0),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  active boolean NOT NULL DEFAULT true,
  reached_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (metric, target)
);
REVOKE ALL ON luminix.platform_goals FROM PUBLIC, luminix_api;
INSERT INTO luminix.platform_goals (metric, target, label)
SELECT 'active_non_exempt', t, CASE WHEN t = 50 THEN 'Primeira meta: 50 usuários ativos (não isentos)'
  ELSE t || ' usuários ativos (não isentos)' END
  FROM unnest(ARRAY[50, 100, 150, 200, 250, 300, 500, 1000]) t;

-- Alertas de saúde: um por chave, abre e fecha; o e-mail sai na abertura e na volta ao normal.
CREATE TABLE luminix.platform_alerts (
  key text PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 80),
  firing boolean NOT NULL DEFAULT false,
  detail text CHECK (length(detail) <= 500),
  opened_at timestamptz,
  resolved_at timestamptz,
  notified_at timestamptz,
  count integer NOT NULL DEFAULT 0
);
REVOKE ALL ON luminix.platform_alerts FROM PUBLIC, luminix_api;

-- Sugestões do suporte, feedbacks, melhorias e tarefas.
CREATE TABLE luminix.platform_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('suggestion', 'feedback', 'bug', 'improvement', 'todo')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  body text CHECK (length(body) <= 4000),
  source text NOT NULL DEFAULT 'panel' CHECK (source IN ('panel', 'support', 'app', 'whatsapp')),
  clinic_id uuid REFERENCES luminix.clinics(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'doing', 'done', 'dismissed')),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  created_by uuid REFERENCES luminix.identities(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON luminix.platform_feedback FROM PUBLIC, luminix_api;

-- Métricas que as metas acompanham (todas no banco, nunca vindas do navegador).
CREATE FUNCTION luminix.platform_metric(p_metric text)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RETURN CASE p_metric
    WHEN 'spaces' THEN (SELECT count(*) FROM luminix.clinics WHERE status = 'active')
    WHEN 'clients' THEN (SELECT count(*) FROM luminix.clinic_clients)
    WHEN 'appointments_month' THEN (SELECT count(*) FROM luminix.appointments
      WHERE created_at >= date_trunc('month', now()))
    WHEN 'paying' THEN (SELECT count(*) FROM luminix.clinics c
      WHERE c.status = 'active' AND luminix.clinic_access_state(c.id)->>'state' = 'active'
        AND NOT (luminix.clinic_access_state(c.id)->>'complimentary')::boolean)
    WHEN 'active_non_exempt' THEN (SELECT count(*) FROM luminix.clinics c
      WHERE c.status = 'active'
        AND NOT (luminix.clinic_access_state(c.id)->>'complimentary')::boolean
        AND (EXISTS (SELECT 1 FROM luminix.clinic_memberships m JOIN luminix.identities i ON i.id = m.identity_id
                      WHERE m.clinic_id = c.id AND i.last_seen_at > now() - interval '7 days')
          OR EXISTS (SELECT 1 FROM luminix.appointments a
                      WHERE a.clinic_id = c.id AND a.created_at > now() - interval '7 days')))
    ELSE 0 END;
END $$;

-- Panorama completo dos espaços (substitui o da migration 0157).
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

CREATE OR REPLACE FUNCTION luminix.platform_overview(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN jsonb_build_object(
    'now', now(),
    'identities', (SELECT count(*) FROM luminix.identities WHERE status = 'active'),
    'seen24h', (SELECT count(*) FROM luminix.identities WHERE last_seen_at > now() - interval '1 day'),
    'seen7d', (SELECT count(*) FROM luminix.identities WHERE last_seen_at > now() - interval '7 days'),
    'clientProfiles', (SELECT count(*) FROM luminix.client_profiles),
    'clinicClients', (SELECT count(*) FROM luminix.clinic_clients),
    'appointmentsTotal', (SELECT count(*) FROM luminix.appointments),
    'activeNonExempt', luminix.platform_metric('active_non_exempt'),
    'aiTodayUsd', (SELECT coalesce(sum(cost_usd), 0) FROM luminix.marketing_ai_usage
                    WHERE created_at >= date_trunc('day', now())),
    'aiMonthUsd', (SELECT coalesce(sum(cost_usd), 0) FROM luminix.marketing_ai_usage
                    WHERE created_at >= date_trunc('month', now())),
    'whatsappToday', (SELECT count(*) FROM luminix.whatsapp_dispatches WHERE claimed_at >= date_trunc('day', now())),
    'whatsappMonth', (SELECT count(*) FROM luminix.whatsapp_dispatches WHERE claimed_at >= date_trunc('month', now())),
    'whatsappStatus30d', (SELECT coalesce(jsonb_object_agg(k, n), '{}'::jsonb) FROM (
        SELECT coalesce(status, CASE WHEN accepted_at IS NULL THEN 'pending' ELSE 'accepted' END) k, count(*) n
          FROM luminix.whatsapp_dispatches WHERE claimed_at > now() - interval '30 days' GROUP BY 1) w),
    'onboardingSteps', (SELECT coalesce(jsonb_object_agg(step, n), '{}'::jsonb) FROM (
        SELECT d.step, count(*) n FROM luminix.onboarding_drafts d
          JOIN luminix.clinics c ON c.id = d.clinic_id
         WHERE d.status <> 'completed' AND c.status = 'draft' GROUP BY d.step) o),
    'days', (SELECT jsonb_agg(jsonb_build_object(
        'day', d::date,
        'signups', (SELECT count(*) FROM luminix.clinics c
                     WHERE c.created_at >= d AND c.created_at < d + interval '1 day'),
        'identities', (SELECT count(*) FROM luminix.identities i
                        WHERE i.created_at >= d AND i.created_at < d + interval '1 day'),
        'appointments', (SELECT count(*) FROM luminix.appointments a
                          WHERE a.created_at >= d AND a.created_at < d + interval '1 day'),
        'clients', (SELECT count(*) FROM luminix.clinic_clients cc
                     WHERE cc.created_at >= d AND cc.created_at < d + interval '1 day'),
        'whatsapp', (SELECT count(*) FROM luminix.whatsapp_dispatches w
                      WHERE w.claimed_at >= d AND w.claimed_at < d + interval '1 day'),
        'aiUsd', (SELECT coalesce(sum(u.cost_usd), 0) FROM luminix.marketing_ai_usage u
                   WHERE u.created_at >= d AND u.created_at < d + interval '1 day')
      ) ORDER BY d)
      FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()),
                           interval '1 day') d),
    'heartbeats', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'name', name, 'beatAt', beat_at, 'startedAt', started_at) ORDER BY name), '[]'::jsonb)
      FROM luminix.platform_heartbeats WHERE beat_at > now() - interval '1 day'),
    'alerts', (SELECT coalesce(jsonb_agg(jsonb_build_object('key', key, 'firing', firing, 'detail', detail,
        'openedAt', opened_at, 'resolvedAt', resolved_at, 'count', count) ORDER BY firing DESC, opened_at DESC NULLS LAST), '[]'::jsonb)
      FROM luminix.platform_alerts),
    'alertEmail', (SELECT value FROM luminix.platform_settings WHERE key = 'alert_email')
  );
END $$;

CREATE FUNCTION luminix.platform_set_alert_email(p_identity uuid, p_email text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_email IS NULL OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Invalid e-mail' USING ERRCODE = '22023';
  END IF;
  INSERT INTO luminix.platform_settings (key, value) VALUES ('alert_email', p_email)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
END $$;

CREATE FUNCTION luminix.platform_goals_list(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'metric', g.metric, 'target', g.target,
      'label', g.label, 'active', g.active, 'reachedAt', g.reached_at, 'notifiedAt', g.notified_at,
      'current', m.v) ORDER BY g.metric, g.target), '[]'::jsonb)
    FROM luminix.platform_goals g
    JOIN LATERAL (SELECT luminix.platform_metric(g.metric) v) m ON true);
END $$;

CREATE FUNCTION luminix.platform_goal_save(p_identity uuid, p_id uuid, p_metric text, p_target integer,
  p_label text, p_active boolean)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_goals (metric, target, label, active)
    VALUES (p_metric, p_target, p_label, p_active) RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_goals SET metric = p_metric, target = p_target, label = p_label,
      active = p_active,
      reached_at = CASE WHEN metric = p_metric AND target = p_target THEN reached_at END,
      notified_at = CASE WHEN metric = p_metric AND target = p_target THEN notified_at END
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Goal not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION luminix.platform_goal_delete(p_identity uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  DELETE FROM luminix.platform_goals WHERE id = p_id;
END $$;

-- Chamado pelos processos da API: marca as metas atingidas e devolve as que ainda precisam de
-- e-mail (cada meta é devolvida a um só processo, mesmo com várias máquinas ao mesmo tempo).
CREATE FUNCTION luminix.platform_claim_goals()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v jsonb; v_email text;
BEGIN
  SELECT value INTO v_email FROM luminix.platform_settings WHERE key = 'alert_email';
  UPDATE luminix.platform_goals g SET reached_at = now()
   WHERE g.active AND g.reached_at IS NULL AND luminix.platform_metric(g.metric) >= g.target;
  IF v_email IS NULL THEN RETURN jsonb_build_object('email', NULL, 'goals', '[]'::jsonb); END IF;
  WITH claimed AS (
    UPDATE luminix.platform_goals g SET notified_at = now()
     WHERE g.id IN (SELECT id FROM luminix.platform_goals
                     WHERE active AND reached_at IS NOT NULL AND notified_at IS NULL
                     FOR UPDATE SKIP LOCKED)
    RETURNING g.metric, g.target, g.label)
  SELECT coalesce(jsonb_agg(jsonb_build_object('metric', metric, 'target', target, 'label', label,
    'current', luminix.platform_metric(metric))), '[]'::jsonb) INTO v FROM claimed;
  RETURN jsonb_build_object('email', v_email, 'goals', v);
END $$;

-- Liga ou desliga um alerta. Devolve o e-mail de destino quando é preciso avisar (abriu ou
-- voltou ao normal); um alerta aberto repete o e-mail no máximo a cada 6 horas.
CREATE FUNCTION luminix.platform_alert(p_key text, p_firing boolean, p_detail text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r luminix.platform_alerts%ROWTYPE; v_notify text; v_email text;
BEGIN
  INSERT INTO luminix.platform_alerts (key) VALUES (left(p_key, 80)) ON CONFLICT DO NOTHING;
  SELECT * INTO r FROM luminix.platform_alerts WHERE key = left(p_key, 80) FOR UPDATE;
  IF p_firing AND NOT r.firing THEN
    UPDATE luminix.platform_alerts SET firing = true, detail = left(p_detail, 500), opened_at = now(),
      resolved_at = NULL, notified_at = now(), count = count + 1 WHERE key = r.key;
    v_notify := 'opened';
  ELSIF p_firing AND r.notified_at < now() - interval '6 hours' THEN
    UPDATE luminix.platform_alerts SET detail = left(p_detail, 500), notified_at = now() WHERE key = r.key;
    v_notify := 'still';
  ELSIF p_firing THEN
    UPDATE luminix.platform_alerts SET detail = left(p_detail, 500) WHERE key = r.key;
  ELSIF NOT p_firing AND r.firing THEN
    UPDATE luminix.platform_alerts SET firing = false, resolved_at = now(), notified_at = now()
     WHERE key = r.key;
    v_notify := 'resolved';
  END IF;
  SELECT value INTO v_email FROM luminix.platform_settings WHERE key = 'alert_email';
  RETURN jsonb_build_object('notify', v_notify, 'email', v_email);
END $$;

-- Dados para os alertas de saúde, lidos pelos processos.
CREATE FUNCTION luminix.platform_health_signals()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'heartbeats', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', name,
        'ageSeconds', extract(epoch FROM now() - beat_at)::int)), '[]'::jsonb)
      FROM luminix.platform_heartbeats WHERE beat_at > now() - interval '1 day'),
    'aiTodayUsd', (SELECT coalesce(sum(cost_usd), 0) FROM luminix.marketing_ai_usage
                    WHERE created_at >= date_trunc('day', now())),
    'aiMonthUsd', (SELECT coalesce(sum(cost_usd), 0) FROM luminix.marketing_ai_usage
                    WHERE created_at >= date_trunc('month', now())),
    'whatsapp24h', (SELECT count(*) FROM luminix.whatsapp_dispatches WHERE claimed_at > now() - interval '1 day'),
    'whatsappFailed24h', (SELECT count(*) FROM luminix.whatsapp_dispatches
                           WHERE claimed_at > now() - interval '1 day' AND status = 'failed'),
    'pushPending', (SELECT count(*) FROM luminix.push_outbox WHERE created_at < now() - interval '30 minutes'
                      AND sent_at IS NULL)
  )
$$;

CREATE FUNCTION luminix.platform_feedback_list(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'title', f.title,
      'body', f.body, 'source', f.source, 'clinicId', f.clinic_id, 'clinicName', c.name,
      'status', f.status, 'priority', f.priority, 'createdAt', f.created_at, 'updatedAt', f.updated_at)
      ORDER BY f.created_at DESC), '[]'::jsonb)
    FROM luminix.platform_feedback f LEFT JOIN luminix.clinics c ON c.id = f.clinic_id);
END $$;

CREATE FUNCTION luminix.platform_feedback_save(p_identity uuid, p_id uuid, p_kind text, p_title text,
  p_body text, p_source text, p_clinic uuid, p_status text, p_priority text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_feedback (kind, title, body, source, clinic_id, status, priority, created_by)
    VALUES (p_kind, p_title, p_body, p_source, p_clinic, p_status, p_priority, p_identity)
    RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_feedback SET kind = p_kind, title = p_title, body = p_body,
      source = p_source, clinic_id = p_clinic, status = p_status, priority = p_priority,
      updated_at = now()
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Feedback not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION luminix.platform_feedback_delete(p_identity uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  DELETE FROM luminix.platform_feedback WHERE id = p_id;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'platform_metric(text)', 'platform_set_alert_email(uuid, text)', 'platform_goals_list(uuid)',
    'platform_goal_save(uuid, uuid, text, integer, text, boolean)', 'platform_goal_delete(uuid, uuid)',
    'platform_claim_goals()', 'platform_alert(text, boolean, text)', 'platform_health_signals()',
    'platform_feedback_list(uuid)',
    'platform_feedback_save(uuid, uuid, text, text, text, text, uuid, text, text)',
    'platform_feedback_delete(uuid, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION luminix.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION luminix.%s TO luminix_api', f);
  END LOOP;
END $$;
