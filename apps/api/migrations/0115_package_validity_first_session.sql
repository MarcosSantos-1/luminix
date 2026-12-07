-- Validade do pacote (pedido do dono, 2026-12-07): o prazo vale para começar. Se a primeira
-- sessão foi marcada dentro da validade, o pacote não vence mais e as outras sessões são feitas
-- quando a cliente quiser. Só vence o pacote que não começou a tempo.

CREATE FUNCTION luminix.client_package_expired(p_clinic uuid, p_package uuid, p_on date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT cp.expires_on IS NOT NULL AND p_on > cp.expires_on
     AND NOT EXISTS (
       SELECT 1 FROM luminix.appointments a
        WHERE a.clinic_id = cp.clinic_id AND a.client_package_id = cp.id
          AND a.status IN ('scheduled', 'confirmed', 'completed', 'no_show')
          AND (a.starts_at AT TIME ZONE coalesce(
                (SELECT s.timezone FROM luminix.clinic_settings s WHERE s.clinic_id = cp.clinic_id),
                'America/Sao_Paulo'))::date <= cp.expires_on)
    FROM luminix.client_packages cp
   WHERE cp.clinic_id = p_clinic AND cp.id = p_package
$$;
REVOKE ALL ON FUNCTION luminix.client_package_expired(uuid, uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_package_expired(uuid, uuid, date) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.use_client_package(p_clinic uuid, p_appointment uuid, p_package uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_package luminix.client_packages%ROWTYPE; v_appointment luminix.appointments%ROWTYPE;
  v_zone text; v_item_sessions integer;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid package' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  SELECT * INTO v_package FROM luminix.client_packages
   WHERE clinic_id = p_clinic AND id = p_package FOR UPDATE;
  SELECT * INTO v_appointment FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment FOR UPDATE;
  SELECT coalesce(timezone, 'America/Sao_Paulo') INTO v_zone
    FROM luminix.clinic_settings WHERE clinic_id = p_clinic;
  SELECT sessions INTO v_item_sessions FROM luminix.client_package_items
   WHERE clinic_id = p_clinic AND client_package_id = p_package
     AND service_id = v_appointment.service_id;
  IF v_package.id IS NULL OR v_appointment.id IS NULL
    OR v_package.status <> 'active'
    OR v_appointment.client_package_id IS NOT NULL
    OR v_package.clinic_client_id <> v_appointment.clinic_client_id
    OR v_item_sessions IS NULL
    OR luminix.client_package_expired(p_clinic, p_package,
      (v_appointment.starts_at AT TIME ZONE coalesce(v_zone, 'America/Sao_Paulo'))::date)
    OR (v_package.kind = 'combo'
      AND luminix.client_package_used(p_clinic, p_package) >= v_package.sessions_total)
    OR (v_package.kind <> 'combo'
      AND luminix.client_package_used_for(p_clinic, p_package, v_appointment.service_id) >= v_item_sessions) THEN
    RAISE EXCEPTION 'Package unavailable' USING ERRCODE = '55000';
  END IF;
  UPDATE luminix.appointments SET client_package_id = p_package, price_cents = 0,
      updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
END $$;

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
    OR luminix.client_package_expired(p_clinic, p_package,
      (v_row.starts_at AT TIME ZONE 'America/Sao_Paulo')::date)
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
