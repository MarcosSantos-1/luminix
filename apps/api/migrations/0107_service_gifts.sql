-- Presente de serviço avulso (ADR-049): além de um pacote, a cliente pode presentear um
-- atendimento. O preço é o do dia (promoção incluída) e só vale para serviço de preço fixo.
-- Resgatado, vira um "pacote" de uma sessão desse serviço, já pago: aparece em "Seus pacotes" e é
-- agendado sem cobrança, como qualquer pacote próprio.

ALTER TABLE luminix.package_gifts ALTER COLUMN package_id DROP NOT NULL;
ALTER TABLE luminix.package_gifts ADD COLUMN service_id uuid;
ALTER TABLE luminix.package_gifts
  ADD FOREIGN KEY (clinic_id, service_id) REFERENCES luminix.services(clinic_id, id),
  ADD CONSTRAINT package_gifts_one_item CHECK ((package_id IS NULL) <> (service_id IS NULL));
GRANT SELECT (service_id) ON luminix.package_gifts TO luminix_api;

-- A service gift becomes one paid session of that service.
CREATE OR REPLACE FUNCTION luminix.package_from_gift(p_gift luminix.package_gifts, p_client uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_package luminix.service_packages%ROWTYPE; v_id uuid; v_today date := luminix.clinic_today();
  v_service text;
BEGIN
  IF p_gift.service_id IS NOT NULL THEN
    SELECT name INTO v_service FROM luminix.services
     WHERE clinic_id = p_gift.clinic_id AND id = p_gift.service_id;
    INSERT INTO luminix.client_packages (clinic_id, clinic_client_id, package_id, service_id, name,
        sessions_total, price_cents, sold_on, expires_on, finance_entry_id, kind, payment_plan,
        gift_id)
      VALUES (p_gift.clinic_id, p_client, NULL, p_gift.service_id, left(v_service, 120), 1,
        p_gift.amount_cents, v_today, NULL, p_gift.finance_entry_id, 'sessions', 'paid', p_gift.id)
      RETURNING id INTO v_id;
    INSERT INTO luminix.client_package_items (clinic_id, client_package_id, service_id, sessions, position)
      VALUES (p_gift.clinic_id, v_id, p_gift.service_id, 1, 0);
  ELSE
    SELECT * INTO v_package FROM luminix.service_packages
     WHERE clinic_id = p_gift.clinic_id AND id = p_gift.package_id;
    INSERT INTO luminix.client_packages (clinic_id, clinic_client_id, package_id, service_id, name,
        sessions_total, price_cents, sold_on, expires_on, finance_entry_id, kind, duration_minutes,
        payment_plan, gift_id)
      VALUES (p_gift.clinic_id, p_client, v_package.id, v_package.service_id, v_package.name,
        v_package.sessions, p_gift.amount_cents, v_today,
        CASE WHEN v_package.validity_days IS NULL THEN NULL ELSE v_today + v_package.validity_days END,
        p_gift.finance_entry_id, v_package.kind, v_package.duration_minutes, 'paid', p_gift.id)
      RETURNING id INTO v_id;
    INSERT INTO luminix.client_package_items (clinic_id, client_package_id, service_id, sessions, position)
      SELECT p_gift.clinic_id, v_id, service_id, sessions, position
        FROM luminix.service_package_items
       WHERE clinic_id = p_gift.clinic_id AND package_id = v_package.id;
  END IF;
  INSERT INTO luminix.client_package_payments (clinic_id, client_package_id, finance_entry_id)
    VALUES (p_gift.clinic_id, v_id, p_gift.finance_entry_id);
  RETURN v_id;
END $$;

-- Step 1 for a single service: same rules as a package gift (paid in the app, a few open
-- attempts), priced as a visit booked today.
CREATE FUNCTION luminix.client_start_service_gift(
  p_clinic uuid, p_client uuid, p_service uuid, p_name text, p_message text, p_method text,
  p_token text, p_minutes integer
) RETURNS TABLE (id uuid, amount_cents integer, due_at timestamptz, package_name text,
  clinic_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_service luminix.services%ROWTYPE; v_price integer; v_id uuid; v_due timestamptz;
  v_name text := btrim(coalesce(p_name, '')); v_message text := nullif(btrim(coalesce(p_message, '')), '');
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  IF p_minutes NOT BETWEEN 30 AND 120 OR p_method IS NULL OR p_method NOT IN ('pix', 'card')
    OR length(v_name) NOT BETWEEN 1 AND 60 OR length(coalesce(v_message, '')) > 280
    OR p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'Invalid gift' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_service FROM luminix.services s
   WHERE s.clinic_id = p_clinic AND s.id = p_service AND s.status = 'active' AND s.price_type = 'fixed';
  v_price := coalesce(
    (SELECT pr.price_cents FROM luminix.service_promotion(p_clinic, p_service, luminix.clinic_today()) pr),
    v_service.price_cents);
  IF v_service.id IS NULL OR coalesce(v_price, 0) < 50
    OR NOT (SELECT o.app FROM luminix.package_payment_options(p_clinic) o) THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  UPDATE luminix.package_gifts g SET status = 'expired', updated_at = now()
   WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client AND g.status = 'awaiting'
     AND g.payment_due_at < now() - interval '1 hour';
  IF (SELECT count(*) FROM luminix.package_gifts g
       WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client AND g.status = 'awaiting') >= 5 THEN
    RAISE EXCEPTION 'Too many open gifts' USING ERRCODE = '55000';
  END IF;
  v_due := now() + make_interval(mins => p_minutes);
  INSERT INTO luminix.package_gifts (clinic_id, buyer_client_id, service_id, link_token,
      recipient_name, message, amount_cents, payment_method, payment_due_at)
    VALUES (p_clinic, p_client, v_service.id, p_token, v_name, v_message, v_price, p_method, v_due)
    RETURNING package_gifts.id INTO v_id;
  RETURN QUERY SELECT v_id, v_price, v_due, v_service.name,
    (SELECT c.name FROM luminix.clinics c WHERE c.id = p_clinic);
END $$;

-- The buyer's list names the service when the gift is one.
CREATE OR REPLACE FUNCTION luminix.client_gifts(p_clinic uuid, p_client uuid)
RETURNS TABLE (id uuid, status text, recipient_name text, message text, amount_cents integer,
  package_name text, link_token text, claim_until date, opened_at timestamptz,
  claimed_at timestamptz, created_at timestamptz, payment_due_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT g.id,
           CASE WHEN g.status = 'awaiting' AND g.payment_due_at < now() THEN 'expired'
                WHEN g.status = 'ready' AND g.claim_until < luminix.clinic_today() THEN 'unclaimed'
                ELSE g.status END,
           g.recipient_name, g.message, g.amount_cents, coalesce(p.name, s.name),
           CASE WHEN g.status = 'ready' THEN g.link_token END,
           g.claim_until, g.opened_at, g.claimed_at, g.created_at, g.payment_due_at
      FROM luminix.package_gifts g
      LEFT JOIN luminix.service_packages p ON p.clinic_id = g.clinic_id AND p.id = g.package_id
      LEFT JOIN luminix.services s ON s.clinic_id = g.clinic_id AND s.id = g.service_id
     WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client
       AND NOT (g.status = 'expired' AND g.created_at < now() - interval '7 days')
     ORDER BY g.created_at DESC LIMIT 50;
END $$;

-- Public view: a service gift shows as one session of that service (kind 'service').
CREATE OR REPLACE FUNCTION luminix.read_package_gift(p_token text, p_open boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_state text; v_item jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN RETURN NULL; END IF;
  SELECT * INTO v_gift FROM luminix.package_gifts WHERE link_token = p_token;
  IF NOT FOUND OR v_gift.status IN ('awaiting', 'expired') THEN RETURN NULL; END IF;
  v_state := CASE
    WHEN v_gift.status IN ('claimed', 'kept') THEN 'claimed'
    WHEN v_gift.claim_until < luminix.clinic_today() THEN 'expired'
    ELSE 'ready' END;
  IF p_open AND v_state = 'ready' AND v_gift.opened_at IS NULL THEN
    UPDATE luminix.package_gifts SET opened_at = now()
     WHERE clinic_id = v_gift.clinic_id AND id = v_gift.id;
  END IF;
  IF v_gift.service_id IS NOT NULL THEN
    SELECT jsonb_build_object('name', s.name, 'kind', 'service', 'sessions', 1,
        'validityDays', NULL, 'durationMinutes', s.duration_minutes,
        'items', jsonb_build_array(jsonb_build_object('name', s.name, 'sessions', 1)))
      INTO v_item FROM luminix.services s
     WHERE s.clinic_id = v_gift.clinic_id AND s.id = v_gift.service_id;
  ELSE
    SELECT jsonb_build_object(
        'name', p.name, 'kind', p.kind, 'sessions', p.sessions, 'validityDays', p.validity_days,
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'sessions', i.sessions)
                                            ORDER BY i.position, s.name)
                             FROM luminix.service_package_items i
                             JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
                            WHERE i.clinic_id = p.clinic_id AND i.package_id = p.id), '[]'::jsonb))
      INTO v_item FROM luminix.service_packages p
     WHERE p.clinic_id = v_gift.clinic_id AND p.id = v_gift.package_id;
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'state', v_state,
      'recipientName', v_gift.recipient_name,
      'buyerName', split_part(btrim(b.display_name), ' ', 1),
      'message', CASE WHEN v_state = 'ready' THEN v_gift.message END,
      'claimUntil', v_gift.claim_until,
      'package', v_item,
      'clinic', jsonb_build_object(
        'name', c.name,
        'slug', CASE WHEN cp.public_enabled THEN c.slug END,
        'theme', st.theme,
        'logoKey', logo.large_object_key))
      FROM luminix.clinics c
      JOIN luminix.clinic_clients b ON b.clinic_id = v_gift.clinic_id AND b.id = v_gift.buyer_client_id
      LEFT JOIN luminix.clinic_profiles cp ON cp.clinic_id = c.id
      LEFT JOIN luminix.media_assets logo ON logo.clinic_id = c.id
        AND logo.id = cp.logo_asset_id AND logo.status = 'ready'
      LEFT JOIN luminix.clinic_settings st ON st.clinic_id = c.id
     WHERE c.id = v_gift.clinic_id);
END $$;

REVOKE ALL ON FUNCTION
  luminix.client_start_service_gift(uuid, uuid, uuid, text, text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  luminix.client_start_service_gift(uuid, uuid, uuid, text, text, text, text, integer) TO luminix_api;
