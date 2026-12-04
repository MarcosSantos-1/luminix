-- 1. A cliente recebe um push quando o espaço aprova o pedido em domicílio (0096).
-- 2. Cancelamento feito pelo painel fica com origem 'clinic': a observação que o espaço escreveu
--    passa a aparecer para a cliente (app e push), como já acontecia nos cancelamentos automáticos.

ALTER TABLE luminix.appointments DROP CONSTRAINT appointments_cancellation_origin_check;
ALTER TABLE luminix.appointments ADD CONSTRAINT appointments_cancellation_origin_check
  CHECK (cancellation_origin IS NULL OR cancellation_origin IN
    ('schedule_change', 'deposit_expired', 'payment_expired', 'clinic'));

CREATE OR REPLACE FUNCTION luminix.cancel_appointment(p_clinic uuid, p_appointment uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR length(coalesce(p_note, '')) > 300 THEN
    RAISE EXCEPTION 'Invalid appointment' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  UPDATE luminix.appointments
     SET status = 'canceled', status_note = nullif(btrim(p_note), ''),
         cancellation_origin = coalesce(cancellation_origin, 'clinic'),
         canceled_at = coalesce(canceled_at, now()), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
END $$;

-- Igual à de 0080, com a aprovação do domicílio e o motivo no cancelamento pelo espaço.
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
        v_clinic || ' cancelou ' || v_service || ' de ' || v_when
          || coalesce('. ' || nullif(btrim(NEW.status_note), ''), ''), '/cliente/agenda');
    END IF;
  ELSIF NEW.status = 'confirmed' AND OLD.status = 'scheduled' AND NEW.at_home
        AND NEW.booking_source = 'client' AND NOT v_by_client AND v_client_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (NEW.clinic_id, 'client', 'bookings', v_client_identity, 'Atendimento em casa aprovado 🏠',
      v_service || ' · ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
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
