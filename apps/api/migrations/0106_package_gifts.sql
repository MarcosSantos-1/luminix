-- Presente (ADR-049): a cliente compra um pacote pelo app e manda um link para outra pessoa.
--
-- 1. A compradora escolhe o pacote, escreve o nome de quem vai ganhar e uma mensagem e paga à
--    vista pelo app (Pix ou cartão, na conta Connect do espaço). Só webhook assinado marca "pago".
-- 2. Pago, o link funciona por 90 dias. Quem abre vê o presente; para usar, entra ou se cadastra
--    no Luminix e resgata: o pacote nasce na conta dela, já pago, ligado ao espaço.
-- 3. A compradora pode ficar com o pacote enquanto ninguém resgatou (inclusive depois dos 90
--    dias) e pode gerar um link novo (o anterior deixa de valer).
-- 4. A cliente agenda as sessões de um pacote que já tem (`client_use_own_package`): a visita fica
--    sem custo e usa uma sessão. Vale para presentes e para qualquer pacote dela.
--
-- O link fica guardado como texto porque a compradora precisa reenviá-lo; ele só dá direito a
-- resgatar um pacote já pago deste espaço, uma vez. luminix_api não lê a coluna do link.

CREATE TABLE luminix.package_gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  buyer_client_id uuid NOT NULL,
  package_id uuid NOT NULL,
  link_token text NOT NULL UNIQUE CHECK (link_token ~ '^[A-Za-z0-9_-]{43}$'),
  recipient_name text NOT NULL CHECK (length(btrim(recipient_name)) BETWEEN 1 AND 60),
  message text CHECK (message IS NULL OR length(message) BETWEEN 1 AND 280),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 50 AND 100000000),
  -- awaiting: pagamento aberto · ready: pago, link valendo · claimed: resgatado
  -- kept: a compradora ficou com ele · expired: pagamento não concluído
  status text NOT NULL DEFAULT 'awaiting'
    CHECK (status IN ('awaiting', 'ready', 'claimed', 'kept', 'expired')),
  payment_method text NOT NULL CHECK (payment_method IN ('pix', 'card')),
  payment_due_at timestamptz NOT NULL,
  account_id text CHECK (account_id IS NULL OR account_id ~ '^acct_'),
  session_id text UNIQUE CHECK (session_id IS NULL OR session_id ~ '^cs_'),
  payment_intent_id text CHECK (payment_intent_id IS NULL OR payment_intent_id ~ '^pi_'),
  finance_entry_id uuid,
  paid_at timestamptz,
  claim_until date,
  opened_at timestamptz,
  claimed_client_id uuid,
  client_package_id uuid,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id),
  CHECK (status IN ('awaiting', 'expired') OR (paid_at IS NOT NULL AND claim_until IS NOT NULL
    AND finance_entry_id IS NOT NULL)),
  CHECK ((status IN ('claimed', 'kept')) = (client_package_id IS NOT NULL)),
  CHECK ((status = 'claimed') = (claimed_client_id IS NOT NULL)),
  FOREIGN KEY (clinic_id, buyer_client_id) REFERENCES luminix.clinic_clients(clinic_id, id),
  FOREIGN KEY (clinic_id, package_id) REFERENCES luminix.service_packages(clinic_id, id),
  FOREIGN KEY (clinic_id, finance_entry_id) REFERENCES luminix.finance_entries(clinic_id, id),
  FOREIGN KEY (clinic_id, claimed_client_id) REFERENCES luminix.clinic_clients(clinic_id, id),
  FOREIGN KEY (clinic_id, client_package_id) REFERENCES luminix.client_packages(clinic_id, id)
);
CREATE INDEX package_gifts_buyer ON luminix.package_gifts (clinic_id, buyer_client_id, created_at DESC);

ALTER TABLE luminix.package_gifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.package_gifts FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.package_gifts
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.package_gifts
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON luminix.package_gifts
  FOR EACH ROW EXECUTE FUNCTION luminix.audit_change();
REVOKE ALL ON luminix.package_gifts FROM PUBLIC;
-- Every column but the link: the panel shows who gave what to whom.
GRANT SELECT (id, clinic_id, buyer_client_id, package_id, recipient_name, amount_cents, status,
  payment_method, paid_at, claim_until, opened_at, claimed_client_id, client_package_id,
  claimed_at, created_at) ON luminix.package_gifts TO luminix_api;

-- The package a gift became (the team sees "Presente de Ana").
ALTER TABLE luminix.client_packages ADD COLUMN gift_id uuid;
ALTER TABLE luminix.client_packages
  ADD FOREIGN KEY (clinic_id, gift_id) REFERENCES luminix.package_gifts(clinic_id, id);

-- Copies the catalog package to a client: already paid by the gift's income.
CREATE FUNCTION luminix.package_from_gift(p_gift luminix.package_gifts, p_client uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_package luminix.service_packages%ROWTYPE; v_id uuid; v_today date := luminix.clinic_today();
BEGIN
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
  INSERT INTO luminix.client_package_payments (clinic_id, client_package_id, finance_entry_id)
    VALUES (p_gift.clinic_id, v_id, p_gift.finance_entry_id);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION luminix.package_from_gift(luminix.package_gifts, uuid) FROM PUBLIC;

-- Step 1: the buyer starts a gift. The amount is the catalog price, never a value from the app.
CREATE FUNCTION luminix.client_start_gift(
  p_clinic uuid, p_client uuid, p_package uuid, p_name text, p_message text, p_method text,
  p_token text, p_minutes integer
) RETURNS TABLE (id uuid, amount_cents integer, due_at timestamptz, package_name text,
  clinic_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_package luminix.service_packages%ROWTYPE; v_id uuid; v_due timestamptz;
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
  SELECT * INTO v_package FROM luminix.service_packages p
   WHERE p.clinic_id = p_clinic AND p.id = p_package AND p.status = 'active'
     AND NOT EXISTS (
       SELECT 1 FROM luminix.service_package_items i
         JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
        WHERE i.clinic_id = p.clinic_id AND i.package_id = p.id AND s.status <> 'active');
  IF NOT FOUND OR v_package.price_cents < 50
    OR NOT (SELECT o.app FROM luminix.package_payment_options(p_clinic) o) THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  -- Abandoned attempts close on their own; a few open ones at a time per person.
  UPDATE luminix.package_gifts g SET status = 'expired', updated_at = now()
   WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client AND g.status = 'awaiting'
     AND g.payment_due_at < now() - interval '1 hour';
  IF (SELECT count(*) FROM luminix.package_gifts g
       WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client AND g.status = 'awaiting') >= 5 THEN
    RAISE EXCEPTION 'Too many open gifts' USING ERRCODE = '55000';
  END IF;
  v_due := now() + make_interval(mins => p_minutes);
  INSERT INTO luminix.package_gifts (clinic_id, buyer_client_id, package_id, link_token,
      recipient_name, message, amount_cents, payment_method, payment_due_at)
    VALUES (p_clinic, p_client, v_package.id, p_token, v_name, v_message, v_package.price_cents,
      p_method, v_due)
    RETURNING package_gifts.id INTO v_id;
  RETURN QUERY SELECT v_id, v_package.price_cents, v_due, v_package.name,
    (SELECT c.name FROM luminix.clinics c WHERE c.id = p_clinic);
END $$;

-- Step 2: the Checkout session opened on the space's account.
CREATE FUNCTION luminix.client_open_gift_payment(
  p_clinic uuid, p_client uuid, p_gift uuid, p_account text, p_session text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  UPDATE luminix.package_gifts SET account_id = p_account, session_id = p_session, updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_gift AND buyer_client_id = p_client
     AND status = 'awaiting' AND session_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid gift' USING ERRCODE = '22023'; END IF;
END $$;

-- Checkout could not open: the attempt is closed.
CREATE FUNCTION luminix.client_release_gift(p_clinic uuid, p_client uuid, p_gift uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  UPDATE luminix.package_gifts SET status = 'expired', updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_gift AND buyer_client_id = p_client
     AND status = 'awaiting' AND session_id IS NULL;
END $$;

-- Signed Connect webhook for a gift's session. A gift holds no time slot, so money that arrives
-- late still makes the gift ready (nothing to give back).
CREATE FUNCTION luminix.apply_gift_payment(
  p_event text, p_type text, p_account text, p_session text, p_intent text, p_outcome text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_buyer text; v_entry uuid;
BEGIN
  IF p_event !~ '^evt_' OR p_outcome NOT IN ('paid', 'expired') THEN
    RAISE EXCEPTION 'Invalid payment event' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_gift FROM luminix.package_gifts WHERE session_id = p_session FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown'; END IF;
  IF v_gift.account_id IS DISTINCT FROM p_account THEN
    RAISE EXCEPTION 'Payment owner mismatch' USING ERRCODE = '42501';
  END IF;
  INSERT INTO luminix.connect_events (clinic_id, event_id, event_type)
    VALUES (v_gift.clinic_id, p_event, left(p_type, 80))
  ON CONFLICT (event_id) DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;
  IF v_gift.paid_at IS NOT NULL THEN RETURN 'already_paid'; END IF;

  IF p_outcome = 'expired' THEN
    UPDATE luminix.package_gifts SET status = 'expired', updated_at = now()
     WHERE clinic_id = v_gift.clinic_id AND id = v_gift.id AND status = 'awaiting';
    RETURN 'expired';
  END IF;

  SELECT display_name INTO v_buyer FROM luminix.clinic_clients
   WHERE clinic_id = v_gift.clinic_id AND id = v_gift.buyer_client_id;
  INSERT INTO luminix.finance_entries
    (clinic_id, kind, amount_cents, occurred_on, description, category, method)
  VALUES (v_gift.clinic_id, 'income', v_gift.amount_cents, luminix.clinic_today(),
    left('Presente pelo app · ' || coalesce(v_buyer, 'Cliente') || ' para ' || v_gift.recipient_name, 160),
    'Pacotes', CASE WHEN v_gift.payment_method = 'pix' THEN 'pix' ELSE 'credit' END)
  RETURNING id INTO v_entry;
  UPDATE luminix.package_gifts
     SET status = 'ready', paid_at = now(), finance_entry_id = v_entry,
         claim_until = luminix.clinic_today() + 90,
         payment_intent_id = coalesce(p_intent, payment_intent_id), updated_at = now()
   WHERE clinic_id = v_gift.clinic_id AND id = v_gift.id;
  RETURN 'paid';
END $$;

-- The buyer's gifts at this space (the link only while it can still be claimed).
CREATE FUNCTION luminix.client_gifts(p_clinic uuid, p_client uuid)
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
           g.recipient_name, g.message, g.amount_cents, p.name,
           CASE WHEN g.status = 'ready' THEN g.link_token END,
           g.claim_until, g.opened_at, g.claimed_at, g.created_at, g.payment_due_at
      FROM luminix.package_gifts g
      JOIN luminix.service_packages p ON p.clinic_id = g.clinic_id AND p.id = g.package_id
     WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client
       AND NOT (g.status = 'expired' AND g.created_at < now() - interval '7 days')
     ORDER BY g.created_at DESC LIMIT 50;
END $$;

-- The open Checkout of a gift still being paid (the buyer closed Stripe's page).
CREATE FUNCTION luminix.client_gift_checkout(p_clinic uuid, p_client uuid, p_gift uuid)
RETURNS TABLE (account_id text, session_id text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT g.account_id, g.session_id FROM luminix.package_gifts g
   WHERE g.clinic_id = p_clinic AND g.id = p_gift AND g.buyer_client_id = p_client
     AND g.status = 'awaiting' AND g.payment_due_at > now() AND g.session_id IS NOT NULL;
END $$;

-- A new link for a gift nobody claimed yet; the previous one stops working.
CREATE FUNCTION luminix.client_renew_gift_link(p_clinic uuid, p_client uuid, p_gift uuid, p_token text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'Invalid gift' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.package_gifts
     SET link_token = p_token, opened_at = NULL,
         claim_until = greatest(claim_until, luminix.clinic_today() + 30), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_gift AND buyer_client_id = p_client AND status = 'ready';
  IF NOT FOUND THEN RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000'; END IF;
END $$;

-- The buyer keeps the package herself (nobody claimed it, or she changed her mind).
CREATE FUNCTION luminix.client_keep_gift(p_clinic uuid, p_client uuid, p_gift uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_package uuid;
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_gift FROM luminix.package_gifts
   WHERE clinic_id = p_clinic AND id = p_gift AND buyer_client_id = p_client FOR UPDATE;
  IF NOT FOUND OR v_gift.status <> 'ready' THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  v_package := luminix.package_from_gift(v_gift, p_client);
  UPDATE luminix.package_gifts SET status = 'kept', client_package_id = v_package, updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_gift;
  RETURN v_package;
END $$;

-- Public view of a link (no login). p_open marks the first time a person opened it (link
-- previews only read). NULL when the link does not exist or never got paid.
CREATE FUNCTION luminix.read_package_gift(p_token text, p_open boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_state text;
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
  RETURN (
    SELECT jsonb_build_object(
      'state', v_state,
      'recipientName', v_gift.recipient_name,
      'buyerName', split_part(btrim(b.display_name), ' ', 1),
      'message', CASE WHEN v_state = 'ready' THEN v_gift.message END,
      'claimUntil', v_gift.claim_until,
      'package', jsonb_build_object(
        'name', p.name, 'kind', p.kind, 'sessions', p.sessions, 'validityDays', p.validity_days,
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'sessions', i.sessions)
                                            ORDER BY i.position, s.name)
                             FROM luminix.service_package_items i
                             JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
                            WHERE i.clinic_id = p.clinic_id AND i.package_id = p.id), '[]'::jsonb)),
      'clinic', jsonb_build_object(
        'name', c.name,
        'slug', CASE WHEN cp.public_enabled THEN c.slug END,
        'theme', st.theme,
        'logoKey', logo.large_object_key))
      FROM luminix.clinics c
      JOIN luminix.service_packages p ON p.clinic_id = v_gift.clinic_id AND p.id = v_gift.package_id
      JOIN luminix.clinic_clients b ON b.clinic_id = v_gift.clinic_id AND b.id = v_gift.buyer_client_id
      LEFT JOIN luminix.clinic_profiles cp ON cp.clinic_id = c.id
      LEFT JOIN luminix.media_assets logo ON logo.clinic_id = c.id
        AND logo.id = cp.logo_asset_id AND logo.status = 'ready'
      LEFT JOIN luminix.clinic_settings st ON st.clinic_id = c.id
     WHERE c.id = v_gift.clinic_id);
END $$;

-- The person who opened the link takes the gift: she joins the space (if not yet) and the
-- package is born in her account, already paid. The buyer cannot take her own gift this way.
CREATE FUNCTION luminix.client_claim_gift(p_token text, p_share boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_profile uuid; v_slug text; v_client uuid;
  v_package uuid; v_buyer_identity uuid; v_name text; v_clinic_name text;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  v_profile := luminix.client_profile_id();
  IF v_profile IS NULL THEN RAISE EXCEPTION 'Profile missing' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_gift FROM luminix.package_gifts WHERE link_token = p_token FOR UPDATE;
  IF NOT FOUND OR v_gift.status <> 'ready' OR v_gift.claim_until < luminix.clinic_today() THEN
    RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000';
  END IF;
  SELECT pr.identity_id INTO v_buyer_identity
    FROM luminix.clinic_clients b JOIN luminix.client_profiles pr ON pr.id = b.client_profile_id
   WHERE b.clinic_id = v_gift.clinic_id AND b.id = v_gift.buyer_client_id;
  IF v_buyer_identity = luminix.client_identity() THEN
    RAISE EXCEPTION 'Own gift' USING ERRCODE = '55000';
  END IF;
  SELECT c.slug, c.name INTO v_slug, v_clinic_name FROM luminix.clinics c WHERE c.id = v_gift.clinic_id;
  PERFORM luminix.client_join_clinic(v_slug, coalesce(p_share, false));
  SELECT cc.id, split_part(btrim(cc.display_name), ' ', 1) INTO v_client, v_name
    FROM luminix.clinic_clients cc
   WHERE cc.clinic_id = v_gift.clinic_id AND cc.client_profile_id = v_profile
     AND cc.status = 'active' AND cc.client_removed_at IS NULL;
  IF v_client IS NULL THEN RAISE EXCEPTION 'Gift unavailable' USING ERRCODE = '55000'; END IF;
  v_package := luminix.package_from_gift(v_gift, v_client);
  UPDATE luminix.package_gifts
     SET status = 'claimed', claimed_client_id = v_client, client_package_id = v_package,
         claimed_at = now(), opened_at = coalesce(opened_at, now()), updated_at = now()
   WHERE clinic_id = v_gift.clinic_id AND id = v_gift.id;
  IF v_buyer_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (v_gift.clinic_id, 'client', 'bookings', v_buyer_identity, 'Seu presente foi resgatado',
      coalesce(v_name, v_gift.recipient_name) || ' já está com o presente de ' || v_clinic_name,
      '/cliente/presentes');
  END IF;
  RETURN jsonb_build_object('slug', v_slug, 'clientPackageId', v_package);
END $$;

-- Her own packages at this space with what is left (to book sessions from them).
CREATE FUNCTION luminix.client_own_packages(p_clinic uuid, p_client uuid)
RETURNS TABLE (id uuid, package_id uuid, name text, kind text, sessions_total integer, used integer,
  expires_on date, duration_minutes integer, gift_from text, items jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT cp.id, cp.package_id, cp.name, cp.kind, cp.sessions_total::integer,
           luminix.client_package_used(p_clinic, cp.id), cp.expires_on,
           cp.duration_minutes::integer,
           CASE WHEN g.claimed_client_id = p_client THEN split_part(btrim(b.display_name), ' ', 1) END,
           coalesce((SELECT jsonb_agg(jsonb_build_object('serviceId', i.service_id, 'name', s.name,
                       'sessions', i.sessions,
                       'used', luminix.client_package_used_for(p_clinic, cp.id, i.service_id))
                       ORDER BY i.position, s.name)
                       FROM luminix.client_package_items i
                       JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
                      WHERE i.clinic_id = cp.clinic_id AND i.client_package_id = cp.id), '[]'::jsonb)
      FROM luminix.client_packages cp
      LEFT JOIN luminix.package_gifts g ON g.clinic_id = cp.clinic_id AND g.id = cp.gift_id
      LEFT JOIN luminix.clinic_clients b ON b.clinic_id = g.clinic_id AND b.id = g.buyer_client_id
     WHERE cp.clinic_id = p_clinic AND cp.clinic_client_id = p_client AND cp.status = 'active'
       AND (cp.expires_on IS NULL OR cp.expires_on >= luminix.clinic_today())
     ORDER BY cp.created_at DESC LIMIT 30;
END $$;

-- Right after the client books: the visit uses one session of a package she already has.
-- Same rules as the team's `use_client_package`, checked for her own record.
CREATE FUNCTION luminix.client_use_own_package(
  p_clinic uuid, p_client uuid, p_appointment uuid, p_package uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_package luminix.client_packages%ROWTYPE; v_row luminix.appointments%ROWTYPE;
  v_item_sessions integer;
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_package FROM luminix.client_packages
   WHERE clinic_id = p_clinic AND id = p_package AND clinic_client_id = p_client FOR UPDATE;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment AND clinic_client_id = p_client
     AND booking_source = 'client' AND status IN ('scheduled', 'confirmed') FOR UPDATE;
  SELECT sessions INTO v_item_sessions FROM luminix.client_package_items
   WHERE clinic_id = p_clinic AND client_package_id = p_package AND service_id = v_row.service_id;
  IF v_package.id IS NULL OR v_row.id IS NULL OR v_package.status <> 'active'
    OR v_row.client_package_id IS NOT NULL OR v_row.requested_package_id IS NOT NULL
    OR v_row.online_payment_status IS NOT NULL OR v_row.deposit_status IS NOT NULL
    OR v_item_sessions IS NULL
    OR (v_package.expires_on IS NOT NULL
      AND (v_row.starts_at AT TIME ZONE 'America/Sao_Paulo')::date > v_package.expires_on)
    OR (v_package.kind = 'combo'
      AND luminix.client_package_used(p_clinic, p_package) >= v_package.sessions_total)
    OR (v_package.kind <> 'combo'
      AND luminix.client_package_used_for(p_clinic, p_package, v_row.service_id) >= v_item_sessions) THEN
    RAISE EXCEPTION 'Package unavailable' USING ERRCODE = '55000';
  END IF;
  UPDATE luminix.appointments
     SET client_package_id = p_package, price_cents = 0, updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
END $$;

REVOKE ALL ON FUNCTION
  luminix.client_gift_checkout(uuid, uuid, uuid),
  luminix.client_start_gift(uuid, uuid, uuid, text, text, text, text, integer),
  luminix.client_open_gift_payment(uuid, uuid, uuid, text, text),
  luminix.client_release_gift(uuid, uuid, uuid),
  luminix.apply_gift_payment(text, text, text, text, text, text),
  luminix.client_gifts(uuid, uuid),
  luminix.client_renew_gift_link(uuid, uuid, uuid, text),
  luminix.client_keep_gift(uuid, uuid, uuid),
  luminix.read_package_gift(text, boolean),
  luminix.client_claim_gift(text, boolean),
  luminix.client_own_packages(uuid, uuid),
  luminix.client_use_own_package(uuid, uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  luminix.client_gift_checkout(uuid, uuid, uuid),
  luminix.client_start_gift(uuid, uuid, uuid, text, text, text, text, integer),
  luminix.client_open_gift_payment(uuid, uuid, uuid, text, text),
  luminix.client_release_gift(uuid, uuid, uuid),
  luminix.apply_gift_payment(text, text, text, text, text, text),
  luminix.client_gifts(uuid, uuid),
  luminix.client_renew_gift_link(uuid, uuid, uuid, text),
  luminix.client_keep_gift(uuid, uuid, uuid),
  luminix.read_package_gift(text, boolean),
  luminix.client_claim_gift(text, boolean),
  luminix.client_own_packages(uuid, uuid),
  luminix.client_use_own_package(uuid, uuid, uuid, uuid) TO luminix_api;
