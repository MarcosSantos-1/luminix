-- When the confirmation request and the reminder of a visit last left by WhatsApp, so the panel
-- can show it. The time of the message is compared with rescheduled_at: after a new time, the
-- old messages no longer count.
ALTER TABLE luminix.appointments
  ADD COLUMN whatsapp_confirmation_sent_at timestamptz,
  ADD COLUMN whatsapp_reminder_sent_at timestamptz;

CREATE FUNCTION luminix.mark_appointment_whatsapp(p_clinic uuid, p_appointment uuid, p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_kind NOT IN ('confirm', 'reminder') THEN
    RAISE EXCEPTION 'Invalid message' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  UPDATE luminix.appointments
     SET whatsapp_confirmation_sent_at =
           CASE WHEN p_kind = 'confirm' THEN now() ELSE whatsapp_confirmation_sent_at END,
         whatsapp_reminder_sent_at =
           CASE WHEN p_kind = 'reminder' THEN now() ELSE whatsapp_reminder_sent_at END
   WHERE clinic_id = p_clinic AND id = p_appointment;
END $$;
REVOKE ALL ON FUNCTION luminix.mark_appointment_whatsapp(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.mark_appointment_whatsapp(uuid, uuid, text) TO luminix_api;
