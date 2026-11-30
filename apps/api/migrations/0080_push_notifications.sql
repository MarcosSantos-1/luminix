-- Push notifications (ADR-041): browser Web Push for the admin and the client site, Expo push for
-- the apps. Only appointment events that need a person's attention are queued; stock, finance and
-- other bookkeeping never become a push. The API worker drains the outbox.

CREATE TABLE luminix.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL REFERENCES luminix.identities(id),
  -- 'staff' devices belong to one clinic; 'client' devices follow the client account.
  audience text NOT NULL CHECK (audience IN ('staff', 'client')),
  clinic_id uuid REFERENCES luminix.clinics(id),
  kind text NOT NULL CHECK (kind IN ('web', 'expo')),
  endpoint text NOT NULL CHECK (length(endpoint) BETWEEN 10 AND 2048),
  p256dh text CHECK (p256dh IS NULL OR length(p256dh) <= 200),
  auth text CHECK (auth IS NULL OR length(auth) <= 100),
  -- Staff categories turned off on this device (bookings, cancellations, presence, deposits).
  muted text[] NOT NULL DEFAULT '{}'
    CHECK (muted <@ ARRAY['bookings', 'cancellations', 'presence', 'deposits']::text[]),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  CHECK ((audience = 'staff') = (clinic_id IS NOT NULL)),
  CHECK (kind <> 'web' OR (p256dh IS NOT NULL AND auth IS NOT NULL)),
  UNIQUE (endpoint, audience, clinic_id)
);
CREATE UNIQUE INDEX push_subscriptions_client_endpoint
  ON luminix.push_subscriptions (endpoint) WHERE audience = 'client';
CREATE INDEX push_subscriptions_identity ON luminix.push_subscriptions (identity_id);
REVOKE ALL ON luminix.push_subscriptions FROM PUBLIC;

CREATE TABLE luminix.push_outbox (
  id bigserial PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  audience text NOT NULL CHECK (audience IN ('staff', 'client')),
  category text NOT NULL,
  -- Client pushes go to this account only.
  identity_id uuid REFERENCES luminix.identities(id),
  title text NOT NULL,
  body text NOT NULL,
  url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  attempts smallint NOT NULL DEFAULT 0
);
CREATE INDEX push_outbox_pending ON luminix.push_outbox (id) WHERE sent_at IS NULL;
REVOKE ALL ON luminix.push_outbox FROM PUBLIC;

-- No grants to luminix_api: only the functions below touch these tables. Under FORCE RLS the
-- owner sees a person's own devices, and everything only inside the worker functions, which set
-- luminix.push_worker for their own transaction.
ALTER TABLE luminix.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_or_worker ON luminix.push_subscriptions
  USING (identity_id = nullif(current_setting('luminix.identity_id', true), '')::uuid
    OR current_setting('luminix.push_worker', true) = 'on')
  WITH CHECK (identity_id = nullif(current_setting('luminix.identity_id', true), '')::uuid
    OR current_setting('luminix.push_worker', true) = 'on');
ALTER TABLE luminix.push_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.push_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY queue_any ON luminix.push_outbox FOR INSERT WITH CHECK (true);
CREATE POLICY worker_reads ON luminix.push_outbox FOR SELECT
  USING (current_setting('luminix.push_worker', true) = 'on');
CREATE POLICY worker_updates ON luminix.push_outbox FOR UPDATE
  USING (current_setting('luminix.push_worker', true) = 'on');

-- The signed-in person registers one device. Staff must belong to the clinic.
CREATE FUNCTION luminix.save_push_subscription(
  p_audience text, p_clinic uuid, p_kind text, p_endpoint text, p_p256dh text, p_auth text,
  p_muted text[]
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_identity uuid := nullif(current_setting('luminix.identity_id', true), '')::uuid;
BEGIN
  IF v_identity IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF p_audience = 'staff' AND NOT EXISTS (
    SELECT 1 FROM luminix.clinic_memberships
     WHERE clinic_id = p_clinic AND identity_id = v_identity AND status = 'active') THEN
    RAISE EXCEPTION 'Clinic access denied' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('luminix.push_worker', 'on', true);
  DELETE FROM luminix.push_subscriptions
   WHERE endpoint = p_endpoint AND audience = p_audience
     AND clinic_id IS NOT DISTINCT FROM (CASE WHEN p_audience = 'staff' THEN p_clinic END);
  INSERT INTO luminix.push_subscriptions (identity_id, audience, clinic_id, kind, endpoint, p256dh, auth, muted)
  VALUES (v_identity, p_audience, CASE WHEN p_audience = 'staff' THEN p_clinic END, p_kind,
    p_endpoint, p_p256dh, p_auth, coalesce(p_muted, '{}'));
  PERFORM set_config('luminix.push_worker', 'off', true);
END $$;

CREATE FUNCTION luminix.remove_push_subscription(p_endpoint text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  DELETE FROM luminix.push_subscriptions
   WHERE endpoint = p_endpoint
     AND identity_id = nullif(current_setting('luminix.identity_id', true), '')::uuid
$$;

-- What happened to an appointment, told to the other side.
CREATE FUNCTION luminix.queue_appointment_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor uuid := nullif(current_setting('luminix.identity_id', true), '')::uuid;
  v_client_identity uuid; v_client text; v_service text; v_clinic text; v_when text;
  v_by_client boolean; v_cat text; v_title text; v_body text;
BEGIN
  SELECT p.identity_id, cc.display_name INTO v_client_identity, v_client
    FROM luminix.clinic_clients cc
    LEFT JOIN luminix.client_profiles p ON p.id = cc.client_profile_id
   WHERE cc.clinic_id = NEW.clinic_id AND cc.id = NEW.clinic_client_id;
  SELECT name INTO v_service FROM luminix.services WHERE clinic_id = NEW.clinic_id AND id = NEW.service_id;
  SELECT name INTO v_clinic FROM luminix.clinics WHERE id = NEW.clinic_id;
  v_when := to_char(NEW.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
  v_by_client := v_actor IS NOT NULL AND v_actor = v_client_identity;

  IF TG_OP = 'INSERT' THEN
    IF NEW.booking_source = 'client' THEN
      v_cat := 'bookings'; v_title := 'Novo agendamento';
      v_body := coalesce(v_client, 'Cliente') || ' · ' || v_service || ' · ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'bookings', v_client_identity, 'Horário marcado ✨',
        v_service || ' · ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
    END IF;
  ELSIF NEW.status = 'canceled' AND OLD.status IS DISTINCT FROM 'canceled' THEN
    IF v_by_client THEN
      v_cat := 'cancellations'; v_title := 'Horário cancelado';
      v_body := coalesce(v_client, 'Cliente') || ' cancelou · ' || v_service || ' · ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'cancellations', v_client_identity, 'Horário cancelado',
        v_clinic || ' cancelou ' || v_service || ' de ' || v_when, '/cliente/agenda');
    END IF;
  ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at AND NEW.status <> 'canceled' THEN
    IF v_by_client THEN
      v_cat := 'cancellations'; v_title := 'Horário remarcado';
      v_body := coalesce(v_client, 'Cliente') || ' remarcou ' || v_service || ' para ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'cancellations', v_client_identity, 'Horário remarcado',
        v_service || ' agora é ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
    END IF;
  ELSIF NEW.client_confirmed_at IS NOT NULL AND OLD.client_confirmed_at IS NULL THEN
    v_cat := 'presence'; v_title := 'Presença confirmada ✅';
    v_body := coalesce(v_client, 'Cliente') || ' · ' || v_service || ' · ' || v_when;
  ELSIF NEW.deposit_status = 'reported' AND OLD.deposit_status IS DISTINCT FROM 'reported' THEN
    v_cat := 'deposits'; v_title := 'Sinal informado pela cliente';
    v_body := coalesce(v_client, 'Cliente') || ' diz que pagou o sinal · confira o Pix';
  ELSIF NEW.deposit_status = 'confirmed' AND OLD.deposit_status IS DISTINCT FROM 'confirmed'
    AND v_client_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (NEW.clinic_id, 'client', 'deposits', v_client_identity, 'Sinal confirmado 💖',
      v_service || ' · ' || v_when || ' está garantido.', '/cliente/agenda');
  END IF;

  IF v_cat IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, title, body, url)
    VALUES (NEW.clinic_id, 'staff', v_cat, v_title, v_body, '/');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.queue_appointment_push() FROM PUBLIC;
CREATE TRIGGER queue_push AFTER INSERT OR UPDATE OF status, starts_at, client_confirmed_at, deposit_status
  ON luminix.appointments FOR EACH ROW EXECUTE FUNCTION luminix.queue_appointment_push();

-- Worker: take a batch of pending pushes with every device that should receive each one.
CREATE FUNCTION luminix.claim_push_batch(p_limit integer)
RETURNS TABLE (outbox_id bigint, title text, body text, url text, clinic_slug text,
  subscription_id uuid, kind text, endpoint text, p256dh text, auth text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM set_config('luminix.push_worker', 'on', true);
  RETURN QUERY
  WITH batch AS (
    UPDATE luminix.push_outbox o SET sent_at = now(), attempts = o.attempts + 1
     WHERE o.id IN (SELECT x.id FROM luminix.push_outbox x WHERE x.sent_at IS NULL
                     ORDER BY x.id LIMIT least(greatest(p_limit, 1), 200) FOR UPDATE SKIP LOCKED)
    RETURNING o.*
  )
  SELECT b.id, b.title, b.body, b.url, c.slug, s.id, s.kind, s.endpoint, s.p256dh, s.auth
    FROM batch b
    JOIN luminix.clinics c ON c.id = b.clinic_id
    JOIN luminix.push_subscriptions s ON
      (b.audience = 'client' AND s.audience = 'client' AND s.identity_id = b.identity_id)
      OR (b.audience = 'staff' AND s.audience = 'staff' AND s.clinic_id = b.clinic_id
          AND NOT (b.category = ANY (s.muted))
          AND EXISTS (SELECT 1 FROM luminix.clinic_memberships m
                       WHERE m.clinic_id = b.clinic_id AND m.identity_id = s.identity_id
                         AND m.status = 'active'));
END $$;

CREATE FUNCTION luminix.drop_push_subscription(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM set_config('luminix.push_worker', 'on', true);
  DELETE FROM luminix.push_subscriptions WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION luminix.save_push_subscription(text, uuid, text, text, text, text, text[]),
  luminix.remove_push_subscription(text), luminix.claim_push_batch(integer),
  luminix.drop_push_subscription(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_push_subscription(text, uuid, text, text, text, text, text[]),
  luminix.remove_push_subscription(text), luminix.claim_push_batch(integer),
  luminix.drop_push_subscription(uuid) TO luminix_api;
