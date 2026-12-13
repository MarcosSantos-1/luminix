-- Painel da Kommite, parte 3: indicações e afiliados, avisos com botão e tipo, e observabilidade
-- da API (requisições por minuto e últimos erros). Tudo só por funções que conferem o admin.

-- Avisos: tipo e botão opcional. O horário de início vem do painel (padrão: próxima 00:00).
ALTER TABLE luminix.platform_announcements
  ADD COLUMN kind text NOT NULL DEFAULT 'info' CHECK (kind IN ('info', 'novidade', 'manutencao', 'dica')),
  ADD COLUMN cta_label text CHECK (cta_label IS NULL OR length(trim(cta_label)) BETWEEN 1 AND 40),
  ADD COLUMN cta_url text CHECK (cta_url IS NULL OR (cta_url ~ '^(https://|/)' AND length(cta_url) <= 500));

DROP FUNCTION luminix.platform_announcement_save(uuid, uuid, text, text, text, uuid, timestamptz, timestamptz, boolean);
CREATE FUNCTION luminix.platform_announcement_save(p_identity uuid, p_id uuid, p_title text,
  p_body text, p_tone text, p_clinic uuid, p_starts timestamptz, p_ends timestamptz, p_active boolean,
  p_kind text, p_cta_label text, p_cta_url text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_announcements
      (title, body, tone, clinic_id, starts_at, ends_at, active, created_by, kind, cta_label, cta_url)
    VALUES (p_title, p_body, p_tone, p_clinic, coalesce(p_starts, now()), p_ends, p_active, p_identity,
      p_kind, p_cta_label, p_cta_url)
    RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_announcements SET title = p_title, body = p_body, tone = p_tone,
      clinic_id = p_clinic, starts_at = coalesce(p_starts, starts_at), ends_at = p_ends,
      active = p_active, kind = p_kind, cta_label = p_cta_label, cta_url = p_cta_url
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Announcement not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION luminix.platform_announcements_list(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'title', a.title, 'body', a.body, 'tone', a.tone, 'kind', a.kind,
      'ctaLabel', a.cta_label, 'ctaUrl', a.cta_url, 'clinicId', a.clinic_id,
      'clinicName', c.name, 'startsAt', a.starts_at, 'endsAt', a.ends_at, 'active', a.active,
      'createdAt', a.created_at) ORDER BY a.starts_at DESC), '[]'::jsonb)
    FROM luminix.platform_announcements a LEFT JOIN luminix.clinics c ON c.id = a.clinic_id);
END $$;

CREATE OR REPLACE FUNCTION luminix.clinic_announcements(p_clinic uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'body', body,
    'tone', tone, 'kind', kind, 'ctaLabel', cta_label, 'ctaUrl', cta_url) ORDER BY starts_at DESC), '[]'::jsonb)
    FROM luminix.platform_announcements
   WHERE active AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now())
     AND (clinic_id IS NULL OR clinic_id = p_clinic)
$$;

-- Afiliados: amigos ganham a primeira mensalidade; parceiros, um valor fixo por indicação.
CREATE TABLE luminix.platform_affiliates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('friend', 'partner')),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{3,20}$'),
  email text CHECK (email IS NULL OR length(email) <= 320),
  phone text CHECK (phone IS NULL OR length(phone) <= 30),
  pix_key text CHECK (pix_key IS NULL OR length(pix_key) <= 140),
  reward_cents integer NOT NULL CHECK (reward_cents BETWEEN 0 AND 1000000),
  active boolean NOT NULL DEFAULT true,
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Cada indicação: pendente até o espaço pagar, depois "a pagar" e por fim "paga" ao afiliado.
CREATE TABLE luminix.platform_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id uuid NOT NULL REFERENCES luminix.platform_affiliates(id),
  clinic_id uuid REFERENCES luminix.clinics(id),
  lead_name text CHECK (lead_name IS NULL OR length(lead_name) <= 160),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'qualified', 'paid', 'canceled')),
  reward_cents integer NOT NULL CHECK (reward_cents BETWEEN 0 AND 1000000),
  qualified_at timestamptz,
  paid_at timestamptz,
  payment_note text CHECK (payment_note IS NULL OR length(payment_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id)
);

-- Observabilidade: requisições por minuto e por processo, e os últimos erros 5xx.
CREATE TABLE luminix.platform_request_stats (
  minute timestamptz NOT NULL,
  process text NOT NULL CHECK (length(process) <= 80),
  requests integer NOT NULL,
  errors_5xx integer NOT NULL,
  errors_4xx integer NOT NULL,
  total_ms bigint NOT NULL,
  max_ms integer NOT NULL,
  PRIMARY KEY (minute, process)
);
CREATE TABLE luminix.platform_error_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  process text NOT NULL CHECK (length(process) <= 80),
  method text NOT NULL CHECK (length(method) <= 10),
  route text NOT NULL CHECK (length(route) <= 200),
  status integer NOT NULL,
  message text CHECK (length(message) <= 500)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_affiliates', 'platform_referrals', 'platform_request_stats',
    'platform_error_log'] LOOP
    EXECUTE format('REVOKE ALL ON luminix.%I FROM PUBLIC, luminix_api', t);
    EXECUTE format('ALTER TABLE luminix.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE luminix.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

CREATE FUNCTION luminix.platform_record_requests(p_process text, p_minute timestamptz, p_requests integer,
  p_5xx integer, p_4xx integer, p_total_ms bigint, p_max_ms integer, p_errors jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO luminix.platform_request_stats AS s VALUES
    (date_trunc('minute', p_minute), left(p_process, 80), p_requests, p_5xx, p_4xx, p_total_ms, p_max_ms)
  ON CONFLICT (minute, process) DO UPDATE SET requests = s.requests + EXCLUDED.requests,
    errors_5xx = s.errors_5xx + EXCLUDED.errors_5xx, errors_4xx = s.errors_4xx + EXCLUDED.errors_4xx,
    total_ms = s.total_ms + EXCLUDED.total_ms, max_ms = greatest(s.max_ms, EXCLUDED.max_ms);
  INSERT INTO luminix.platform_error_log (at, process, method, route, status, message)
  SELECT (e->>'at')::timestamptz, left(p_process, 80), left(e->>'method', 10), left(e->>'route', 200),
         (e->>'status')::int, left(e->>'message', 500)
    FROM jsonb_array_elements(coalesce(p_errors, '[]'::jsonb)) e
   LIMIT 50;
  -- Guarda 14 dias de minutos e os 500 erros mais recentes.
  DELETE FROM luminix.platform_request_stats WHERE minute < now() - interval '14 days';
  DELETE FROM luminix.platform_error_log WHERE id < (SELECT max(id) - 500 FROM luminix.platform_error_log);
END $$;

CREATE FUNCTION luminix.platform_observability(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN jsonb_build_object(
    'hours', (SELECT coalesce(jsonb_agg(jsonb_build_object('hour', h, 'requests', coalesce(r, 0),
        'errors', coalesce(e, 0), 'avgMs', coalesce(a, 0), 'maxMs', coalesce(m, 0)) ORDER BY h), '[]'::jsonb)
      FROM (SELECT g h, sum(s.requests) r, sum(s.errors_5xx) e,
                   round(sum(s.total_ms)::numeric / nullif(sum(s.requests), 0)) a, max(s.max_ms) m
              FROM generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') g
              LEFT JOIN luminix.platform_request_stats s ON date_trunc('hour', s.minute) = g
             GROUP BY g) x),
    'last15m', (SELECT jsonb_build_object('requests', coalesce(sum(requests), 0), 'errors', coalesce(sum(errors_5xx), 0),
        'errors4xx', coalesce(sum(errors_4xx), 0), 'avgMs', coalesce(round(sum(total_ms)::numeric / nullif(sum(requests), 0)), 0))
      FROM luminix.platform_request_stats WHERE minute > now() - interval '15 minutes'),
    'errors', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', at, 'process', process, 'method', method,
        'route', route, 'status', status, 'message', message) ORDER BY at DESC), '[]'::jsonb)
      FROM (SELECT * FROM luminix.platform_error_log ORDER BY id DESC LIMIT 100) l),
    'topErrorRoutes', (SELECT coalesce(jsonb_agg(jsonb_build_object('route', route, 'count', n) ORDER BY n DESC), '[]'::jsonb)
      FROM (SELECT method || ' ' || route route, count(*) n FROM luminix.platform_error_log
             WHERE at > now() - interval '7 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 8) t)
  );
END $$;

-- Sinais extras para os alertas: taxa de erro dos últimos 15 minutos.
CREATE OR REPLACE FUNCTION luminix.platform_health_signals()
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
                      AND sent_at IS NULL),
    'requests15m', (SELECT coalesce(sum(requests), 0) FROM luminix.platform_request_stats
                     WHERE minute > now() - interval '15 minutes'),
    'errors15m', (SELECT coalesce(sum(errors_5xx), 0) FROM luminix.platform_request_stats
                   WHERE minute > now() - interval '15 minutes')
  )
$$;

CREATE FUNCTION luminix.platform_referrals_data(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  -- Uma indicação pendente vira "a pagar" quando o espaço indicado passa a pagar de verdade.
  RETURN jsonb_build_object(
    'affiliates', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind,
        'code', a.code, 'email', a.email, 'phone', a.phone, 'pixKey', a.pix_key, 'rewardCents', a.reward_cents,
        'active', a.active, 'notes', a.notes, 'createdAt', a.created_at,
        'referrals', (SELECT count(*) FROM luminix.platform_referrals r WHERE r.affiliate_id = a.id AND r.status <> 'canceled'),
        'owedCents', (SELECT coalesce(sum(reward_cents), 0) FROM luminix.platform_referrals r WHERE r.affiliate_id = a.id AND r.status = 'qualified'),
        'paidCents', (SELECT coalesce(sum(reward_cents), 0) FROM luminix.platform_referrals r WHERE r.affiliate_id = a.id AND r.status = 'paid')
      ) ORDER BY a.created_at DESC), '[]'::jsonb) FROM luminix.platform_affiliates a),
    'referrals', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'affiliateId', r.affiliate_id,
        'affiliateName', a.name, 'affiliateKind', a.kind, 'clinicId', r.clinic_id, 'clinicName', c.name,
        'leadName', r.lead_name, 'status', r.status, 'rewardCents', r.reward_cents,
        'clinicPaying', c.id IS NOT NULL AND (luminix.clinic_access_state(c.id)->>'state') = 'active'
          AND NOT (luminix.clinic_access_state(c.id)->>'complimentary')::boolean,
        'qualifiedAt', r.qualified_at, 'paidAt', r.paid_at, 'paymentNote', r.payment_note, 'createdAt', r.created_at
      ) ORDER BY r.created_at DESC), '[]'::jsonb)
      FROM luminix.platform_referrals r JOIN luminix.platform_affiliates a ON a.id = r.affiliate_id
      LEFT JOIN luminix.clinics c ON c.id = r.clinic_id)
  );
END $$;

CREATE FUNCTION luminix.platform_affiliate_save(p_identity uuid, p_id uuid, p_data jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_affiliates (name, kind, code, email, phone, pix_key, reward_cents, active, notes)
    VALUES (p_data->>'name', p_data->>'kind', upper(p_data->>'code'), p_data->>'email', p_data->>'phone',
      p_data->>'pixKey', (p_data->>'rewardCents')::int, coalesce((p_data->>'active')::boolean, true), p_data->>'notes')
    RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_affiliates SET name = p_data->>'name', kind = p_data->>'kind',
      code = upper(p_data->>'code'), email = p_data->>'email', phone = p_data->>'phone',
      pix_key = p_data->>'pixKey', reward_cents = (p_data->>'rewardCents')::int,
      active = coalesce((p_data->>'active')::boolean, true), notes = p_data->>'notes'
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Affiliate not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION luminix.platform_referral_save(p_identity uuid, p_id uuid, p_data jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid; v_status text := coalesce(p_data->>'status', 'pending'); v_reward int;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  SELECT reward_cents INTO v_reward FROM luminix.platform_affiliates WHERE id = (p_data->>'affiliateId')::uuid;
  IF v_reward IS NULL THEN RAISE EXCEPTION 'Affiliate not found' USING ERRCODE = 'P0002'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_referrals (affiliate_id, clinic_id, lead_name, status, reward_cents,
      qualified_at, paid_at, payment_note)
    VALUES ((p_data->>'affiliateId')::uuid, (p_data->>'clinicId')::uuid, p_data->>'leadName', v_status,
      coalesce((p_data->>'rewardCents')::int, v_reward),
      CASE WHEN v_status IN ('qualified', 'paid') THEN now() END, CASE WHEN v_status = 'paid' THEN now() END,
      p_data->>'paymentNote')
    RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_referrals SET affiliate_id = (p_data->>'affiliateId')::uuid,
      clinic_id = (p_data->>'clinicId')::uuid, lead_name = p_data->>'leadName', status = v_status,
      reward_cents = coalesce((p_data->>'rewardCents')::int, reward_cents),
      qualified_at = CASE WHEN v_status IN ('qualified', 'paid') THEN coalesce(qualified_at, now()) END,
      paid_at = CASE WHEN v_status = 'paid' THEN coalesce(paid_at, now()) END,
      payment_note = p_data->>'paymentNote'
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Referral not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION luminix.platform_referral_delete(p_identity uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  DELETE FROM luminix.platform_referrals WHERE id = p_id;
END $$;

-- O worker marca como "a pagar" as indicações cujo espaço passou a pagar.
CREATE FUNCTION luminix.platform_qualify_referrals()
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE n integer;
BEGIN
  UPDATE luminix.platform_referrals r SET status = 'qualified', qualified_at = now()
   WHERE r.status = 'pending' AND r.clinic_id IS NOT NULL
     AND (luminix.clinic_access_state(r.clinic_id)->>'state') = 'active'
     AND NOT (luminix.clinic_access_state(r.clinic_id)->>'complimentary')::boolean
     AND EXISTS (SELECT 1 FROM luminix.clinic_subscriptions s
                  WHERE s.clinic_id = r.clinic_id AND s.paid_until IS NOT NULL);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'platform_announcement_save(uuid, uuid, text, text, text, uuid, timestamptz, timestamptz, boolean, text, text, text)',
    'platform_record_requests(text, timestamptz, integer, integer, integer, bigint, integer, jsonb)',
    'platform_observability(uuid)', 'platform_referrals_data(uuid)', 'platform_affiliate_save(uuid, uuid, jsonb)',
    'platform_referral_save(uuid, uuid, jsonb)', 'platform_referral_delete(uuid, uuid)',
    'platform_qualify_referrals()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION luminix.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION luminix.%s TO luminix_api', f);
  END LOOP;
END $$;
