-- Domicílio, quarta parte (ADR-046):
-- 1. O espaço pode sugerir outro dia/horário para um pedido em casa; a cliente aceita (o horário
--    passa a ser o novo e o atendimento fica aprovado) ou recusa (continua como estava, no
--    horário original). Enquanto ela não responde, nada muda no atendimento.
-- 2. Quando a própria cliente remarca um atendimento em casa, ele volta a esperar a aprovação.

ALTER TABLE luminix.appointments
  ADD COLUMN proposed_starts_at timestamptz,
  ADD COLUMN proposed_ends_at timestamptz,
  ADD CHECK ((proposed_starts_at IS NULL) = (proposed_ends_at IS NULL)),
  ADD CHECK (proposed_starts_at IS NULL OR (at_home AND proposed_ends_at > proposed_starts_at));

-- Push à cliente (mesmo formato dos de 0080/0097).
CREATE FUNCTION luminix.queue_client_push(p_clinic uuid, p_client uuid, p_title text, p_body text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
  SELECT p_clinic, 'client', 'bookings', p.identity_id, p_title, p_body, '/cliente/agenda'
    FROM luminix.clinic_clients cc
    JOIN luminix.client_profiles p ON p.id = cc.client_profile_id
   WHERE cc.clinic_id = p_clinic AND cc.id = p_client AND p.identity_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION luminix.queue_client_push(uuid, uuid, text, text) FROM PUBLIC;

CREATE FUNCTION luminix.propose_home_time(
  p_clinic uuid, p_appointment uuid, p_starts timestamptz, p_ends timestamptz
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row luminix.appointments%ROWTYPE; v_service text; v_clinic text;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_starts IS NULL
     OR p_ends <= p_starts OR p_starts <= now() THEN
    RAISE EXCEPTION 'Invalid proposal' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment AND at_home
     AND status IN ('scheduled', 'confirmed') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
  UPDATE luminix.appointments
     SET proposed_starts_at = p_starts, proposed_ends_at = p_ends, updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  SELECT name INTO v_service FROM luminix.services WHERE clinic_id = p_clinic AND id = v_row.service_id;
  SELECT name INTO v_clinic FROM luminix.clinics WHERE id = p_clinic;
  PERFORM luminix.queue_client_push(p_clinic, v_row.clinic_client_id,
    'O espaço sugeriu outro horário 🏠',
    v_clinic || ' sugeriu ' || to_char(p_starts AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
      || ' para ' || v_service || '. Toque para aceitar ou recusar.');
END $$;
REVOKE ALL ON FUNCTION luminix.propose_home_time(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.propose_home_time(uuid, uuid, timestamptz, timestamptz) TO luminix_api;

CREATE FUNCTION luminix.client_answer_home_proposal(
  p_clinic uuid, p_client uuid, p_appointment uuid, p_accept boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row luminix.appointments%ROWTYPE; v_client text; v_service text; v_when text;
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment AND clinic_client_id = p_client
     AND at_home AND status IN ('scheduled', 'confirmed') AND proposed_starts_at IS NOT NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proposal not found' USING ERRCODE = '22023'; END IF;
  SELECT display_name INTO v_client FROM luminix.clinic_clients WHERE clinic_id = p_clinic AND id = p_client;
  SELECT name INTO v_service FROM luminix.services WHERE clinic_id = p_clinic AND id = v_row.service_id;
  v_when := to_char(v_row.proposed_starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
  IF p_accept THEN
    IF v_row.proposed_starts_at <= now() THEN
      RAISE EXCEPTION 'Proposal expired' USING ERRCODE = '22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(p_clinic::text || coalesce(v_row.professional_id::text, ''), 0));
    IF EXISTS (
      SELECT 1 FROM luminix.appointments
       WHERE clinic_id = p_clinic AND id <> p_appointment AND status IN ('scheduled', 'confirmed')
         AND starts_at < v_row.proposed_ends_at AND ends_at > v_row.proposed_starts_at
         AND (v_row.professional_id IS NULL OR professional_id = v_row.professional_id)
    ) THEN
      RAISE EXCEPTION 'Slot taken' USING ERRCODE = '23P01';
    END IF;
    -- Aceitar a sugestão do espaço já é a aprovação (o gatilho abaixo não volta a pendente).
    PERFORM set_config('luminix.home_proposal_accept', 'on', true);
    UPDATE luminix.appointments
       SET previous_starts_at = starts_at, starts_at = proposed_starts_at,
           ends_at = proposed_ends_at, proposed_starts_at = NULL, proposed_ends_at = NULL,
           status = 'confirmed', updated_at = now()
     WHERE clinic_id = p_clinic AND id = p_appointment;
    -- A equipe já recebe "Horário remarcado" pelo gatilho de push (a cliente mudou o horário).
    PERFORM set_config('luminix.home_proposal_accept', 'off', true);
  ELSE
    UPDATE luminix.appointments
       SET proposed_starts_at = NULL, proposed_ends_at = NULL, updated_at = now()
     WHERE clinic_id = p_clinic AND id = p_appointment;
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, title, body, url)
    VALUES (p_clinic, 'staff', 'bookings', 'Horário sugerido recusado',
      coalesce(v_client, 'Cliente') || ' recusou ' || v_when || ' · ' || v_service
        || '. O atendimento continua no horário original.', '/');
  END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.client_answer_home_proposal(uuid, uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_answer_home_proposal(uuid, uuid, uuid, boolean) TO luminix_api;

-- A cliente remarcou um atendimento em casa: volta a esperar o espaço (e uma sugestão em aberto
-- deixa de valer). Remarcações feitas pela equipe continuam aprovadas.
CREATE FUNCTION luminix.home_reschedule_needs_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_actor uuid := nullif(current_setting('luminix.identity_id', true), '')::uuid;
BEGIN
  IF NEW.at_home AND NEW.starts_at IS DISTINCT FROM OLD.starts_at
     AND NEW.status IN ('scheduled', 'confirmed')
     AND current_setting('luminix.home_proposal_accept', true) IS DISTINCT FROM 'on'
     AND v_actor IS NOT NULL AND EXISTS (
       SELECT 1 FROM luminix.clinic_clients cc
         JOIN luminix.client_profiles p ON p.id = cc.client_profile_id
        WHERE cc.clinic_id = NEW.clinic_id AND cc.id = NEW.clinic_client_id
          AND p.identity_id = v_actor) THEN
    NEW.status := 'scheduled';
    NEW.proposed_starts_at := NULL;
    NEW.proposed_ends_at := NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.home_reschedule_needs_approval() FROM PUBLIC;
CREATE TRIGGER home_reschedule_needs_approval BEFORE UPDATE OF starts_at ON luminix.appointments
  FOR EACH ROW EXECUTE FUNCTION luminix.home_reschedule_needs_approval();

-- Cobrança só depois da aprovação: pedido em casa não abre sinal nem pagamento pelo app.
CREATE FUNCTION luminix.home_visit_without_holds() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.at_home AND NEW.status = 'scheduled' AND NEW.booking_source = 'client'
     AND ((NEW.deposit_status = 'awaiting' AND OLD.deposit_status IS DISTINCT FROM 'awaiting')
       OR (NEW.online_payment_status = 'awaiting'
           AND OLD.online_payment_status IS DISTINCT FROM 'awaiting')) THEN
    RAISE EXCEPTION 'Pay after approval' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER home_visit_without_holds BEFORE UPDATE OF deposit_status, online_payment_status
  ON luminix.appointments FOR EACH ROW EXECUTE FUNCTION luminix.home_visit_without_holds();
