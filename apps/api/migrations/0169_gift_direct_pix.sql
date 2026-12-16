-- Presente por Pix direto (ADR-049): o espaço sem pagamentos pela Stripe recebe o presente na
-- própria chave Pix. A compradora avisa que pagou e a equipe confirma (painel ou WhatsApp) depois
-- de conferir no banco. Só a confirmação libera o link e lança a entrada no financeiro.

ALTER TABLE luminix.booking_policies ADD COLUMN gift_pix boolean NOT NULL DEFAULT false;

ALTER TABLE luminix.package_gifts
  ADD COLUMN direct_pix boolean NOT NULL DEFAULT false,
  ADD COLUMN reported_at timestamptz,
  ADD COLUMN disputed_at timestamptz;
GRANT SELECT (direct_pix, reported_at, disputed_at) ON luminix.package_gifts TO luminix_api;

-- Offered only when the automatic way is off: the space turned it on and has a Pix key.
CREATE FUNCTION luminix.gift_pix_ready(p_clinic uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce((SELECT b.gift_pix AND b.pix_key IS NOT NULL
                     FROM luminix.booking_policies b WHERE b.clinic_id = p_clinic), false)
     AND NOT coalesce((SELECT o.app FROM luminix.package_payment_options(p_clinic) o), false)
$$;

CREATE FUNCTION luminix.staff_set_gift_pix(p_clinic uuid, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Invalid setting' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  UPDATE luminix.booking_policies SET gift_pix = p_enabled
   WHERE clinic_id = p_clinic AND (NOT p_enabled OR pix_key IS NOT NULL);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pix key missing' USING ERRCODE = '55000';
  END IF;
END $$;

-- A package or a single fixed-price service (exactly one), priced by the database.
CREATE FUNCTION luminix.client_start_pix_gift(
  p_clinic uuid, p_client uuid, p_package uuid, p_service uuid, p_name text, p_message text,
  p_token text
) RETURNS TABLE (id uuid, amount_cents integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid; v_price integer;
  v_name text := btrim(coalesce(p_name, '')); v_message text := nullif(btrim(coalesce(p_message, '')), '');
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  IF (p_package IS NULL) = (p_service IS NULL)
    OR length(v_name) NOT BETWEEN 1 AND 60 OR length(coalesce(v_message, '')) > 280
    OR p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'Invalid gift' USING ERRCODE = '22023';
  END IF;
  IF p_package IS NOT NULL THEN
    SELECT p.price_cents INTO v_price FROM luminix.service_packages p
     WHERE p.clinic_id = p_clinic AND p.id = p_package AND p.status = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM luminix.service_package_items i
           JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
          WHERE i.clinic_id = p.clinic_id AND i.package_id = p.id AND s.status <> 'active');
  ELSE
    SELECT coalesce(
        (SELECT pr.price_cents
           FROM luminix.service_promotion(p_clinic, p_service, luminix.clinic_today()) pr),
        s.price_cents) INTO v_price
      FROM luminix.services s
     WHERE s.clinic_id = p_clinic AND s.id = p_service AND s.status = 'active'
       AND s.price_type = 'fixed';
  END IF;
  IF coalesce(v_price, 0) < 50 OR NOT luminix.gift_pix_ready(p_clinic) THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  UPDATE luminix.package_gifts g SET status = 'expired', updated_at = now()
   WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client AND g.status = 'awaiting'
     AND g.payment_due_at < now() - interval '1 hour';
  IF (SELECT count(*) FROM luminix.package_gifts g
       WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client AND g.status = 'awaiting') >= 5 THEN
    RAISE EXCEPTION 'Too many open gifts' USING ERRCODE = '55000';
  END IF;
  INSERT INTO luminix.package_gifts (clinic_id, buyer_client_id, package_id, service_id,
      link_token, recipient_name, message, amount_cents, payment_method, payment_due_at, direct_pix)
    VALUES (p_clinic, p_client, p_package, p_service, p_token, v_name, v_message, v_price, 'pix',
      now() + interval '24 hours', true)
    RETURNING package_gifts.id INTO v_id;
  RETURN QUERY SELECT v_id, v_price;
END $$;

-- "Já paguei". From here on it never expires by itself: the money may already be gone.
CREATE FUNCTION luminix.client_report_gift_pix(p_clinic uuid, p_client uuid, p_gift uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_buyer text;
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_gift FROM luminix.package_gifts
   WHERE clinic_id = p_clinic AND id = p_gift AND buyer_client_id = p_client FOR UPDATE;
  IF NOT FOUND OR NOT v_gift.direct_pix OR v_gift.status <> 'awaiting'
    OR v_gift.payment_due_at < now() THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  IF v_gift.reported_at IS NOT NULL AND v_gift.disputed_at IS NULL THEN RETURN; END IF;
  UPDATE luminix.package_gifts
     SET reported_at = now(), disputed_at = NULL,
         payment_due_at = now() + interval '1 year', updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_gift;
  SELECT display_name INTO v_buyer FROM luminix.clinic_clients
   WHERE clinic_id = p_clinic AND id = p_client;
  INSERT INTO luminix.push_outbox (clinic_id, audience, category, title, body, url)
  VALUES (p_clinic, 'staff', 'bookings', '🎁 Presente pago por Pix',
    coalesce(v_buyer, 'Cliente') || ' avisou que pagou. Confira no banco e confirme.', '/');
END $$;

-- The team saw the money: the link starts working and the income is recorded.
CREATE FUNCTION luminix.staff_confirm_gift_pix(p_clinic uuid, p_gift uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_gift luminix.package_gifts%ROWTYPE; v_buyer text; v_identity uuid;
  v_entry uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  SELECT * INTO v_gift FROM luminix.package_gifts
   WHERE clinic_id = p_clinic AND id = p_gift AND direct_pix FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000'; END IF;
  IF v_gift.paid_at IS NOT NULL THEN RETURN; END IF;
  IF v_gift.status <> 'awaiting' THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  SELECT c.display_name, pr.identity_id INTO v_buyer, v_identity
    FROM luminix.clinic_clients c
    LEFT JOIN luminix.client_profiles pr ON pr.id = c.client_profile_id
   WHERE c.clinic_id = p_clinic AND c.id = v_gift.buyer_client_id;
  INSERT INTO luminix.finance_entries
    (clinic_id, kind, amount_cents, occurred_on, description, category, method,
     created_by_membership_id)
  VALUES (p_clinic, 'income', v_gift.amount_cents, luminix.clinic_today(),
    left('Presente por Pix · ' || coalesce(v_buyer, 'Cliente') || ' para ' || v_gift.recipient_name, 160),
    'Pacotes', 'pix', v_member)
  RETURNING id INTO v_entry;
  UPDATE luminix.package_gifts
     SET status = 'ready', paid_at = now(), finance_entry_id = v_entry, disputed_at = NULL,
         claim_until = luminix.clinic_today() + 90, updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_gift;
  IF v_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (p_clinic, 'client', 'bookings', v_identity, 'Pagamento do presente confirmado',
      'Agora é só enviar o link para ' || split_part(btrim(v_gift.recipient_name), ' ', 1) || '.',
      '/cliente/presentes');
  END IF;
END $$;

-- "Não localizei" keeps the request open; p_cancel closes it.
CREATE FUNCTION luminix.staff_refuse_gift_pix(p_clinic uuid, p_gift uuid, p_cancel boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_identity uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_cancel IS NULL THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  SELECT * INTO v_gift FROM luminix.package_gifts
   WHERE clinic_id = p_clinic AND id = p_gift AND direct_pix AND status = 'awaiting' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000'; END IF;
  IF NOT p_cancel AND v_gift.disputed_at IS NOT NULL THEN RETURN; END IF;
  UPDATE luminix.package_gifts
     SET status = CASE WHEN p_cancel THEN 'expired' ELSE status END,
         disputed_at = now(), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_gift;
  SELECT pr.identity_id INTO v_identity
    FROM luminix.clinic_clients c JOIN luminix.client_profiles pr ON pr.id = c.client_profile_id
   WHERE c.clinic_id = p_clinic AND c.id = v_gift.buyer_client_id;
  IF v_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (p_clinic, 'client', 'bookings', v_identity,
      CASE WHEN p_cancel THEN 'Presente cancelado' ELSE 'Pix do presente não localizado' END,
      'Fale com o espaço e envie o comprovante.', '/cliente/presentes');
  END IF;
END $$;

-- The buyer's list also says where a direct Pix stands.
DROP FUNCTION luminix.client_gifts(uuid, uuid);
CREATE FUNCTION luminix.client_gifts(p_clinic uuid, p_client uuid)
RETURNS TABLE (id uuid, status text, recipient_name text, message text, amount_cents integer,
  package_name text, link_token text, claim_until date, opened_at timestamptz,
  claimed_at timestamptz, created_at timestamptz, payment_due_at timestamptz,
  sessions_total integer, sessions_booked integer, sessions_done integer,
  next_visit timestamptz, expires_on date, direct_pix boolean, reported_at timestamptz,
  disputed_at timestamptz)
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
           g.claim_until, g.opened_at, g.claimed_at, g.created_at, g.payment_due_at,
           cp.sessions_total::integer,
           CASE WHEN cp.id IS NOT NULL THEN luminix.client_package_used(p_clinic, cp.id) END,
           CASE WHEN cp.id IS NOT NULL THEN (SELECT count(*)::integer FROM luminix.appointments a
             WHERE a.clinic_id = p_clinic AND a.client_package_id = cp.id
               AND a.status IN ('completed', 'no_show')) END,
           (SELECT min(a.starts_at) FROM luminix.appointments a
             WHERE a.clinic_id = p_clinic AND a.client_package_id = cp.id
               AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()),
           cp.expires_on, g.direct_pix, g.reported_at, g.disputed_at
      FROM luminix.package_gifts g
      LEFT JOIN luminix.service_packages p ON p.clinic_id = g.clinic_id AND p.id = g.package_id
      LEFT JOIN luminix.services s ON s.clinic_id = g.clinic_id AND s.id = g.service_id
      LEFT JOIN luminix.client_packages cp ON cp.clinic_id = g.clinic_id AND cp.id = g.client_package_id
     WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client
       AND NOT (g.status = 'expired' AND g.created_at < now() - interval '7 days')
     ORDER BY g.created_at DESC LIMIT 50;
END $$;

REVOKE ALL ON FUNCTION
  luminix.client_gifts(uuid, uuid),
  luminix.gift_pix_ready(uuid),
  luminix.staff_set_gift_pix(uuid, boolean),
  luminix.client_start_pix_gift(uuid, uuid, uuid, uuid, text, text, text),
  luminix.client_report_gift_pix(uuid, uuid, uuid),
  luminix.staff_confirm_gift_pix(uuid, uuid),
  luminix.staff_refuse_gift_pix(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  luminix.client_gifts(uuid, uuid),
  luminix.gift_pix_ready(uuid),
  luminix.staff_set_gift_pix(uuid, boolean),
  luminix.client_start_pix_gift(uuid, uuid, uuid, uuid, text, text, text),
  luminix.client_report_gift_pix(uuid, uuid, uuid),
  luminix.staff_confirm_gift_pix(uuid, uuid),
  luminix.staff_refuse_gift_pix(uuid, uuid, boolean) TO luminix_api;
