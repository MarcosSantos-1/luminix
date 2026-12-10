-- The confirmation screen is self-service: cancel (also after the deadline, with the space's
-- retention), take the record into her account and pick another time, with no message to the space.

-- A late cancellation by the client is 'client_request': the retention rules read it. One made
-- in time keeps no origin, as before. Spaces that do not allow online cancellation still refuse.
CREATE OR REPLACE FUNCTION luminix.client_cancel_appointment(p_clinic uuid, p_client uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row luminix.appointments%ROWTYPE; v_policy luminix.booking_policies%ROWTYPE;
  v_late boolean := false;
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment AND clinic_client_id = p_client
     AND status IN ('scheduled', 'confirmed') FOR UPDATE;
  IF NOT FOUND OR v_row.starts_at <= now() THEN
    RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_policy FROM luminix.booking_policies WHERE clinic_id = p_clinic;
  IF v_row.deposit_status IS DISTINCT FROM 'awaiting' AND FOUND THEN
    IF NOT v_policy.allow_client_cancellation THEN
      RAISE EXCEPTION 'Cancellation closed' USING ERRCODE = 'P0001';
    END IF;
    v_late := v_row.starts_at - make_interval(
      mins => luminix.client_change_deadline_minutes(p_clinic, v_row.service_id)) < now();
  END IF;
  UPDATE luminix.appointments
     SET status = 'canceled', updated_at = now(), canceled_at = coalesce(canceled_at, now()),
         cancellation_origin = CASE WHEN v_late THEN 'client_request' ELSE cancellation_origin END
   WHERE clinic_id = p_clinic AND id = p_appointment;
END $$;

CREATE OR REPLACE FUNCTION luminix.answer_appointment_link(p_hash bytea, p_answer text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_row luminix.appointments%ROWTYPE;
  v_late boolean := false;
BEGIN
  IF p_answer IS NULL OR p_answer NOT IN ('confirmed', 'reschedule', 'not_me', 'canceled') THEN
    RAISE EXCEPTION 'Invalid answer' USING ERRCODE = '22023';
  END IF;
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash FOR UPDATE;
  IF NOT FOUND OR v_link.expires_at <= now() OR v_link.answer IN ('not_me', 'canceled') THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = v_link.clinic_id AND id = v_link.appointment_id FOR UPDATE;
  IF p_answer <> 'not_me' AND (v_row.status NOT IN ('scheduled', 'confirmed') OR v_row.starts_at <= now()) THEN
    RAISE EXCEPTION 'Appointment closed' USING ERRCODE = '55000';
  END IF;
  IF p_answer = 'canceled' THEN
    IF v_row.deposit_status IS DISTINCT FROM 'awaiting' AND EXISTS (
      SELECT 1 FROM luminix.booking_policies
       WHERE clinic_id = v_row.clinic_id AND NOT allow_client_cancellation) THEN
      RAISE EXCEPTION 'Cancellation closed' USING ERRCODE = 'P0001';
    END IF;
    v_late := luminix.appointment_cancel_until(v_row.clinic_id, v_row.id) IS NULL;
    UPDATE luminix.appointments
       SET status = 'canceled', status_note = 'Cancelado pela cliente pelo link de confirmação',
           canceled_at = coalesce(canceled_at, now()),
           cancellation_origin = CASE WHEN v_late THEN 'client_request' ELSE cancellation_origin END,
           updated_at = now()
     WHERE clinic_id = v_row.clinic_id AND id = v_row.id;
  END IF;
  IF p_answer = 'confirmed' AND v_row.status = 'scheduled'
     AND v_row.deposit_status IS NULL THEN
    UPDATE luminix.appointments SET status = 'confirmed', updated_at = now()
     WHERE clinic_id = v_row.clinic_id AND id = v_row.id;
  END IF;
  UPDATE luminix.appointment_links
     SET answer = p_answer, answered_at = now(),
         expires_at = CASE WHEN p_answer = 'not_me' THEN now() ELSE expires_at END
   WHERE clinic_id = v_link.clinic_id AND appointment_id = v_link.appointment_id;
  RETURN jsonb_build_object('answer', p_answer);
END $$;

-- A time she picked herself is confirmed by that choice.
CREATE FUNCTION luminix.confirm_own_reschedule() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  -- The team's reschedule also sets reconfirm_starts_at (even when the person is both). Without
  -- client_identity(): it raises when there is no one signed in.
  IF NEW.starts_at IS DISTINCT FROM OLD.starts_at
     AND NEW.reconfirm_starts_at IS NOT DISTINCT FROM OLD.reconfirm_starts_at
     AND EXISTS (SELECT 1 FROM luminix.clinic_clients cc
       JOIN luminix.client_profiles p ON p.id = cc.client_profile_id
      WHERE cc.clinic_id = NEW.clinic_id AND cc.id = NEW.clinic_client_id
        AND p.identity_id = nullif(current_setting('luminix.identity_id', true), '')::uuid) THEN
    NEW.client_confirmed_at := now();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.confirm_own_reschedule() FROM PUBLIC;
CREATE TRIGGER appointments_confirm_own_reschedule
  BEFORE UPDATE OF starts_at ON luminix.appointments
  FOR EACH ROW EXECUTE FUNCTION luminix.confirm_own_reschedule();

-- What she can still do with the visit of a link, and what cancelling now would keep.
CREATE FUNCTION luminix.appointment_link_terms(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_result jsonb;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN RETURN NULL; END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() OR v_link.answer = 'not_me' THEN RETURN NULL; END IF;
  PERFORM set_config('luminix.clinic_id', v_link.clinic_id::text, true);
  SELECT jsonb_build_object(
      'clinicId', a.clinic_id,
      'canCancel', a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
        AND (a.deposit_status IS NOT DISTINCT FROM 'awaiting' OR coalesce(b.allow_client_cancellation, true)),
      'late', a.deposit_status IS DISTINCT FROM 'awaiting' AND now() > a.starts_at - make_interval(
        mins => coalesce(luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)),
      'canReschedule', a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
        AND now() <= a.starts_at - make_interval(mins => coalesce(b.rescheduling_notice_minutes,
          luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)),
      'via', CASE WHEN op.amount_cents IS NOT NULL THEN 'app'
                  WHEN a.deposit_status = 'confirmed' AND a.online_payment_status IS NULL
                    AND a.deposit_cents > 0 THEN 'pix' END,
      'paidCents', coalesce(op.amount_cents,
        CASE WHEN a.deposit_status = 'confirmed' AND a.online_payment_status IS NULL
          THEN a.deposit_cents END, 0),
      'lateKeptCents', coalesce(
        least(op.deposit_cap_cents,
          round(op.amount_cents * op.late_retention_percent / 100.0)::integer),
        CASE WHEN a.deposit_status = 'confirmed' AND a.online_payment_status IS NULL THEN
          round(a.deposit_cents * coalesce(s.late_change_retention_percent,
            b.late_change_retention_percent, 0) / 100.0)::integer END, 0))
    INTO v_result
    FROM luminix.appointments a
    LEFT JOIN luminix.booking_policies b ON b.clinic_id = a.clinic_id
    LEFT JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
    LEFT JOIN LATERAL (
      SELECT o.amount_cents, o.deposit_cap_cents, o.late_retention_percent
        FROM luminix.online_payments o
       WHERE o.clinic_id = a.clinic_id AND o.appointment_id = a.id
         AND o.status = 'paid' AND o.kind <> 'package' AND o.refund_status IS NULL
       ORDER BY o.created_at DESC LIMIT 1) op ON true
   WHERE a.clinic_id = v_link.clinic_id AND a.id = v_link.appointment_id;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION luminix.appointment_link_terms(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.appointment_link_terms(bytea) TO luminix_api;

-- "Remarcar" from the link: the record joins her account, under the same rules as an invite
-- (ADR-050): only a record with no account, and only if she has none at this space.
CREATE FUNCTION luminix.client_claim_from_link(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_profile luminix.client_profiles%ROWTYPE;
  v_client luminix.clinic_clients%ROWTYPE; v_slug text;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  SELECT * INTO v_profile FROM luminix.client_profiles WHERE identity_id = luminix.client_identity();
  IF NOT FOUND OR v_profile.display_name IS NULL THEN
    RAISE EXCEPTION 'Profile missing' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() OR v_link.answer IN ('not_me', 'canceled') THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM set_config('luminix.clinic_id', v_link.clinic_id::text, true);
  SELECT cc.* INTO v_client FROM luminix.appointments a
    JOIN luminix.clinic_clients cc ON cc.clinic_id = a.clinic_id AND cc.id = a.clinic_client_id
   WHERE a.clinic_id = v_link.clinic_id AND a.id = v_link.appointment_id
     AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
   FOR UPDATE OF cc;
  SELECT slug INTO v_slug FROM luminix.clinics WHERE id = v_link.clinic_id AND status = 'active';
  IF v_client.id IS NULL OR v_slug IS NULL OR v_client.status <> 'active' THEN
    RAISE EXCEPTION 'Appointment closed' USING ERRCODE = '55000';
  END IF;
  IF v_client.client_profile_id IS DISTINCT FROM v_profile.id THEN
    IF v_client.client_profile_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM luminix.clinic_clients
       WHERE clinic_id = v_link.clinic_id AND client_profile_id = v_profile.id) THEN
      RAISE EXCEPTION 'Already client' USING ERRCODE = '55000';
    END IF;
  END IF;
  UPDATE luminix.clinic_clients
     SET client_profile_id = v_profile.id, client_removed_at = NULL,
         contact_email = coalesce(contact_email, v_profile.contact_email), updated_at = now()
   WHERE clinic_id = v_link.clinic_id AND id = v_client.id;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN jsonb_build_object('slug', v_slug, 'appointmentId', v_link.appointment_id);
END $$;
REVOKE ALL ON FUNCTION luminix.client_claim_from_link(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_claim_from_link(bytea) TO luminix_api;
