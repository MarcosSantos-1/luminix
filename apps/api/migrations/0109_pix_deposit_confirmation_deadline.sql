-- Manual Pix holds expire whether or not the client said she paid.
ALTER TABLE luminix.booking_policies ALTER COLUMN deposit_hold_minutes SET DEFAULT 60;
UPDATE luminix.appointments
   SET deposit_due_at = least(deposit_due_at, created_at + interval '1 hour', starts_at)
 WHERE deposit_status IN ('awaiting', 'reported') AND status IN ('scheduled', 'confirmed');

CREATE INDEX appointments_pending_pix_deadline_idx ON luminix.appointments (deposit_due_at)
 WHERE deposit_status IN ('awaiting', 'reported') AND status IN ('scheduled', 'confirmed');

CREATE FUNCTION luminix.expire_pix_deposit_holds(p_clinic uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_count integer;
BEGIN
  UPDATE luminix.appointments
     SET status = 'canceled', deposit_status = 'expired', cancellation_origin = 'deposit_expired',
         canceled_at = now(), status_note = 'Sinal não confirmado no prazo', updated_at = now()
   WHERE (p_clinic IS NULL OR clinic_id = p_clinic) AND deposit_status IN ('awaiting', 'reported') AND deposit_due_at <= statement_timestamp()
     AND status IN ('scheduled', 'confirmed');
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION luminix.expire_pix_deposit_holds(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.expire_pix_deposit_holds(uuid) TO luminix_api;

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
  v_due := least(clock_timestamp() + interval '1 hour', v_row.starts_at);
  UPDATE luminix.appointments
     SET deposit_cents = v_cents, deposit_status = 'awaiting', deposit_due_at = v_due,
         status = 'scheduled', updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  RETURN QUERY SELECT v_cents, v_due;
END $$;

CREATE OR REPLACE FUNCTION luminix.expire_deposit_holds(p_clinic uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_count integer; v_online integer;
BEGIN
  IF p_clinic IS NULL THEN RETURN 0; END IF;
  v_count := luminix.expire_pix_deposit_holds(p_clinic);
  UPDATE luminix.appointments
     SET status = 'canceled', online_payment_status = 'expired',
         cancellation_origin = 'payment_expired', canceled_at = now(),
         status_note = 'Pagamento pelo app não concluído', updated_at = now()
   WHERE clinic_id = p_clinic AND online_payment_status = 'awaiting'
     AND online_payment_due_at <= now() AND status IN ('scheduled', 'confirmed');
  GET DIAGNOSTICS v_online = ROW_COUNT;
  RETURN v_count + v_online;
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
     AND deposit_status = 'awaiting' AND deposit_due_at > clock_timestamp()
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
  IF v_row.deposit_status = 'expired' OR v_row.deposit_due_at <= clock_timestamp()
     OR v_row.status NOT IN ('scheduled', 'confirmed') THEN
    RAISE EXCEPTION 'O prazo para confirmar este sinal encerrou ou a reserva já foi cancelada.' USING ERRCODE = '55000';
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

-- Called after staff authorization to serialize appointment actions with deposit confirmation.
CREATE FUNCTION luminix.require_staff_deposit_settled(p_clinic uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE v_status text;
BEGIN
  SELECT deposit_status INTO v_status FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment FOR UPDATE;
  IF v_status IN ('awaiting', 'reported', 'expired') THEN
    RAISE EXCEPTION 'Este agendamento exige a confirmação do sinal. Se o prazo encerrou, crie um novo agendamento.' USING ERRCODE = '55000';
  END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.require_staff_deposit_settled(uuid, uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION luminix.set_appointment_status(p_clinic uuid, p_appointment uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR p_status NOT IN ('scheduled', 'confirmed', 'completed', 'canceled', 'no_show') THEN
    RAISE EXCEPTION 'Invalid appointment status' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  PERFORM luminix.require_staff_deposit_settled(p_clinic, p_appointment);
  UPDATE luminix.appointments SET status = p_status, updated_at = now()
    WHERE clinic_id = p_clinic AND id = p_appointment;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
END $$;

CREATE OR REPLACE FUNCTION luminix.reschedule_appointment(
  p_clinic uuid, p_appointment uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_override_reasons text[]
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'Invalid appointment time' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  PERFORM luminix.require_staff_deposit_settled(p_clinic, p_appointment);
  -- Only appointments still to happen can move; finished or canceled ones are history.
  UPDATE luminix.appointments
     SET previous_starts_at = starts_at, starts_at = p_starts_at, ends_at = p_ends_at,
         override_reasons = coalesce(p_override_reasons, '{}'), rescheduled_at = now(),
         updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment AND status IN ('scheduled', 'confirmed');
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
END $$;

CREATE OR REPLACE FUNCTION luminix.cancel_appointment(p_clinic uuid, p_appointment uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR length(coalesce(p_note, '')) > 300 THEN
    RAISE EXCEPTION 'Invalid appointment' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  PERFORM luminix.require_staff_deposit_settled(p_clinic, p_appointment);
  UPDATE luminix.appointments
     SET status = 'canceled', status_note = nullif(btrim(p_note), ''),
         cancellation_origin = coalesce(cancellation_origin, 'clinic'),
         canceled_at = coalesce(canceled_at, now()), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
END $$;
