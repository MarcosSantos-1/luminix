-- Presente (ADR-049): a compradora vê se quem ganhou já agendou ou usou o presente, e recebe
-- um aviso quando a pessoa agenda. Sessão cancelada volta para o pacote (só contam agendadas,
-- confirmadas, feitas e faltas), enquanto o pacote estiver dentro da validade.

DROP FUNCTION luminix.client_gifts(uuid, uuid);
CREATE FUNCTION luminix.client_gifts(p_clinic uuid, p_client uuid)
RETURNS TABLE (id uuid, status text, recipient_name text, message text, amount_cents integer,
  package_name text, link_token text, claim_until date, opened_at timestamptz,
  claimed_at timestamptz, created_at timestamptz, payment_due_at timestamptz,
  sessions_total integer, sessions_booked integer, sessions_done integer,
  next_visit timestamptz, expires_on date)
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
           cp.expires_on
      FROM luminix.package_gifts g
      LEFT JOIN luminix.service_packages p ON p.clinic_id = g.clinic_id AND p.id = g.package_id
      LEFT JOIN luminix.services s ON s.clinic_id = g.clinic_id AND s.id = g.service_id
      LEFT JOIN luminix.client_packages cp ON cp.clinic_id = g.clinic_id AND cp.id = g.client_package_id
     WHERE g.clinic_id = p_clinic AND g.buyer_client_id = p_client
       AND NOT (g.status = 'expired' AND g.created_at < now() - interval '7 days')
     ORDER BY g.created_at DESC LIMIT 50;
END $$;
REVOKE ALL ON FUNCTION luminix.client_gifts(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_gifts(uuid, uuid) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.client_use_own_package(
  p_clinic uuid, p_client uuid, p_appointment uuid, p_package uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_package luminix.client_packages%ROWTYPE; v_row luminix.appointments%ROWTYPE;
  v_item_sessions integer; v_buyer uuid; v_who text;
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
  -- A gift being used: the buyer hears that it was booked.
  IF v_package.gift_id IS NOT NULL THEN
    SELECT pr.identity_id, split_part(btrim(r.display_name), ' ', 1) INTO v_buyer, v_who
      FROM luminix.package_gifts g
      JOIN luminix.clinic_clients b ON b.clinic_id = g.clinic_id AND b.id = g.buyer_client_id
      JOIN luminix.client_profiles pr ON pr.id = b.client_profile_id
      JOIN luminix.clinic_clients r ON r.clinic_id = g.clinic_id AND r.id = p_client
     WHERE g.clinic_id = p_clinic AND g.id = v_package.gift_id AND g.claimed_client_id = p_client;
    IF v_buyer IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (p_clinic, 'client', 'bookings', v_buyer, 'Seu presente foi agendado',
        coalesce(v_who, 'A pessoa') || ' marcou ' || v_package.name || ' para '
          || to_char(v_row.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.',
        '/cliente/presentes');
    END IF;
  END IF;
END $$;
