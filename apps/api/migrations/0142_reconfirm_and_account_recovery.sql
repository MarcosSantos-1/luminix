-- A time moved by the team must be confirmed again, whoever had booked or confirmed it. The new
-- time is stored: if the client later moves it herself, the requirement no longer matches.
ALTER TABLE luminix.appointments ADD COLUMN reconfirm_starts_at timestamptz;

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
         client_confirmed_at = NULL, reconfirm_starts_at = p_starts_at, updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment AND status IN ('scheduled', 'confirmed');
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
  UPDATE luminix.appointment_links SET answer = NULL, answered_at = NULL
   WHERE clinic_id = p_clinic AND appointment_id = p_appointment
     AND answer IN ('confirmed', 'reschedule');
END $$;

-- A "yes" through the link also stays on the visit, so a newer link does not forget it.
CREATE FUNCTION luminix.keep_link_confirmation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.answer = 'confirmed' AND OLD.answer IS DISTINCT FROM 'confirmed' THEN
    UPDATE luminix.appointments SET client_confirmed_at = now()
     WHERE clinic_id = NEW.clinic_id AND id = NEW.appointment_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.keep_link_confirmation() FROM PUBLIC;
CREATE TRIGGER appointment_links_keep_confirmation
  AFTER UPDATE OF answer ON luminix.appointment_links
  FOR EACH ROW EXECUTE FUNCTION luminix.keep_link_confirmation();

-- Account recovery: the sign-in account behind a linked record. The e-mail of the recovery goes
-- to this account's address, never to the one typed on the record.
CREATE FUNCTION luminix.staff_client_account_uid(p_clinic uuid, p_client uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  RETURN (
    SELECT i.firebase_uid FROM luminix.clinic_clients c
      JOIN luminix.client_profiles p ON p.id = c.client_profile_id
      JOIN luminix.identities i ON i.id = p.identity_id AND i.status = 'active'
     WHERE c.clinic_id = p_clinic AND c.id = p_client AND c.client_removed_at IS NULL);
END $$;
REVOKE ALL ON FUNCTION luminix.staff_client_account_uid(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.staff_client_account_uid(uuid, uuid) TO luminix_api;

-- Messages carry one stable link per visit time, so a reminder does not kill the one sent before.
CREATE OR REPLACE FUNCTION luminix.staff_issue_appointment_link(p_clinic uuid, p_appointment uuid, p_hash bytea)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row luminix.appointments%ROWTYPE; v_expires timestamptz;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR octet_length(p_hash) <> 32 THEN
    RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = 'P0002'; END IF;
  IF v_row.status NOT IN ('scheduled', 'confirmed') OR v_row.starts_at <= now() THEN
    RAISE EXCEPTION 'Appointment closed' USING ERRCODE = '55000';
  END IF;
  -- Works until the visit ends: after that there is nothing left to confirm.
  v_expires := v_row.ends_at;
  INSERT INTO luminix.appointment_links (clinic_id, appointment_id, token_hash, expires_at)
    VALUES (p_clinic, p_appointment, p_hash, v_expires)
  ON CONFLICT (clinic_id, appointment_id) DO UPDATE
    SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = now(),
        -- Sending the same link again keeps what she already answered.
        opened_at = CASE WHEN luminix.appointment_links.token_hash = excluded.token_hash
          THEN luminix.appointment_links.opened_at END,
        answer = CASE WHEN luminix.appointment_links.token_hash = excluded.token_hash
          THEN luminix.appointment_links.answer END,
        answered_at = CASE WHEN luminix.appointment_links.token_hash = excluded.token_hash
          THEN luminix.appointment_links.answered_at END;
  RETURN v_expires;
END $$;
