-- Manual Pix deposits no longer expire (ADR-037, review 2026-12-08): the space confirms or cancels.
-- Online (Stripe) payment holds keep their own deadline.
CREATE OR REPLACE FUNCTION luminix.expire_pix_deposit_holds(p_clinic uuid)
RETURNS integer LANGUAGE sql STABLE SET search_path = pg_catalog AS $$ SELECT 0 $$;

UPDATE luminix.appointments SET deposit_due_at = starts_at
 WHERE deposit_status IN ('awaiting', 'reported') AND status IN ('scheduled', 'confirmed');

CREATE OR REPLACE FUNCTION luminix.client_hold_for_deposit(p_clinic uuid, p_client uuid, p_appointment uuid)
RETURNS TABLE (deposit_cents integer, deposit_due_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row luminix.appointments%ROWTYPE;
        v_cents integer; v_due timestamptz;
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment AND clinic_client_id = p_client
     AND booking_source = 'client' AND status IN ('scheduled', 'confirmed')
     AND deposit_status IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT luminix.service_requires_deposit(p_clinic, v_row.service_id) THEN RETURN; END IF;
  v_cents := luminix.deposit_share(p_clinic, v_row.service_id, v_row.price_cents);
  IF v_cents <= 0 THEN RETURN; END IF;
  v_due := v_row.starts_at;
  UPDATE luminix.appointments
     SET deposit_cents = v_cents, deposit_status = 'awaiting', deposit_due_at = v_due,
         status = 'scheduled', updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  RETURN QUERY SELECT v_cents, v_due;
END $$;

CREATE OR REPLACE FUNCTION luminix.client_report_deposit(p_clinic uuid, p_client uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  UPDATE luminix.appointments
     SET deposit_status = 'reported', deposit_reported_at = now(), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment AND clinic_client_id = p_client
     AND deposit_status = 'awaiting'
     AND status IN ('scheduled', 'confirmed');
  IF NOT FOUND THEN RAISE EXCEPTION 'Deposit unavailable' USING ERRCODE = '55000'; END IF;
END $$;

CREATE OR REPLACE FUNCTION luminix.staff_confirm_deposit(p_clinic uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_row luminix.appointments%ROWTYPE; v_mode text; v_client text;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment FOR UPDATE;
  IF NOT FOUND OR v_row.deposit_status IS NULL THEN
    RAISE EXCEPTION 'Deposit unavailable' USING ERRCODE = '55000';
  END IF;
  IF v_row.deposit_status = 'confirmed' THEN RETURN; END IF;
  IF v_row.deposit_status = 'expired'
     OR v_row.status NOT IN ('scheduled', 'confirmed') THEN
    RAISE EXCEPTION 'A reserva deste sinal já foi cancelada.' USING ERRCODE = '55000';
  END IF;
  SELECT booking_mode INTO v_mode FROM luminix.services
   WHERE clinic_id = p_clinic AND id = v_row.service_id;
  SELECT display_name INTO v_client FROM luminix.clinic_clients
   WHERE clinic_id = p_clinic AND id = v_row.clinic_client_id;
  UPDATE luminix.appointments
     SET deposit_status = 'confirmed', deposit_confirmed_at = now(),
         status = CASE WHEN v_mode = 'instant' THEN 'confirmed' ELSE status END, updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  INSERT INTO luminix.finance_entries
    (clinic_id, kind, amount_cents, occurred_on, description, category, method, appointment_id,
     created_by_membership_id)
  VALUES (p_clinic, 'income', v_row.deposit_cents, luminix.clinic_today(),
    left('Sinal · ' || coalesce(v_client, 'Cliente'), 160), 'Atendimentos', 'pix', p_appointment,
    v_member);
END $$;

CREATE OR REPLACE FUNCTION luminix.cancel_appointment(p_clinic uuid, p_appointment uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR length(coalesce(p_note, '')) > 300 THEN
    RAISE EXCEPTION 'Invalid appointment' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  UPDATE luminix.appointments
     SET status = 'canceled',
         deposit_status = CASE WHEN deposit_status IN ('awaiting', 'reported') THEN 'expired' ELSE deposit_status END,
         status_note = nullif(btrim(p_note), ''),
         cancellation_origin = coalesce(cancellation_origin, 'clinic'),
         canceled_at = coalesce(canceled_at, now()), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
END $$;

CREATE OR REPLACE FUNCTION luminix.queue_appointment_push() RETURNS trigger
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
      v_cat := 'bookings'; v_title := '📅 Novo agendamento';
      v_body := coalesce(v_client, 'Cliente') || ' · ' || v_service || ' · ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'bookings', v_client_identity, '✨ Horário marcado',
        v_service || ' · ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
    END IF;
  ELSIF NEW.status = 'canceled' AND OLD.status IS DISTINCT FROM 'canceled' THEN
    IF v_by_client THEN
      v_cat := 'cancellations'; v_title := '❌ Horário cancelado';
      v_body := coalesce(v_client, 'Cliente') || ' cancelou · ' || v_service || ' · ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'cancellations', v_client_identity, '❌ Horário cancelado',
        v_clinic || ' cancelou ' || v_service || ' de ' || v_when
          || coalesce('. ' || nullif(btrim(NEW.status_note), ''), ''), '/cliente/agenda');
    END IF;
  ELSIF NEW.status = 'confirmed' AND OLD.status = 'scheduled' AND NEW.at_home
        AND NEW.booking_source = 'client' AND NOT v_by_client AND v_client_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (NEW.clinic_id, 'client', 'bookings', v_client_identity, '🏠 Atendimento em casa aprovado',
      v_service || ' · ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
  ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at AND NEW.status <> 'canceled' THEN
    IF v_by_client THEN
      v_cat := 'cancellations'; v_title := '🔁 Horário remarcado';
      v_body := coalesce(v_client, 'Cliente') || ' remarcou ' || v_service || ' para ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'cancellations', v_client_identity, '🔁 Horário remarcado',
        v_service || ' agora é ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
    END IF;
  ELSIF NEW.client_confirmed_at IS NOT NULL AND OLD.client_confirmed_at IS NULL THEN
    v_cat := 'presence'; v_title := '✅ Presença confirmada';
    v_body := coalesce(v_client, 'Cliente') || ' · ' || v_service || ' · ' || v_when;
  ELSIF NEW.deposit_status = 'reported' AND OLD.deposit_status IS DISTINCT FROM 'reported' THEN
    v_cat := 'deposits'; v_title := '💰 Sinal para conferir';
    v_body := coalesce(v_client, 'Cliente') || ' avisou que pagou · ' || v_service || ' · ' || v_when || '. Confira o Pix.';
  ELSIF NEW.deposit_status = 'confirmed' AND OLD.deposit_status IS DISTINCT FROM 'confirmed'
    AND v_client_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (NEW.clinic_id, 'client', 'deposits', v_client_identity, '💖 Sinal confirmado',
      v_service || ' · ' || v_when || ' está garantido. Até lá!', '/cliente/agenda');
  END IF;

  IF v_cat IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, title, body, url)
    VALUES (NEW.clinic_id, 'staff', v_cat, v_title, v_body, '/');
  END IF;
  RETURN NEW;
END $$;

-- Presence confirmed by a WhatsApp reply from the phone on the client's record (ADR-051).
CREATE FUNCTION luminix.whatsapp_confirm_presence(p_clinic uuid, p_appointment uuid, p_phone text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  UPDATE luminix.appointments a
     SET client_confirmed_at = now(),
         status = CASE
           WHEN a.status = 'scheduled'
            AND a.deposit_status IS DISTINCT FROM 'awaiting' AND a.deposit_status IS DISTINCT FROM 'reported'
            AND a.online_payment_status IS DISTINCT FROM 'awaiting'
           THEN 'confirmed' ELSE a.status END,
         updated_at = now()
    FROM luminix.clinic_clients c
   WHERE a.clinic_id = p_clinic AND a.id = p_appointment AND a.status IN ('scheduled', 'confirmed')
     AND a.starts_at > now() AND c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
     AND c.contact_phone = p_phone;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION luminix.whatsapp_confirm_presence(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.whatsapp_confirm_presence(uuid, uuid, text) TO luminix_api;
