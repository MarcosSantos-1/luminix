-- "Não localizei" of a deposit also reaches the client's phone, as the gift one already does.
CREATE OR REPLACE FUNCTION luminix.staff_dispute_deposit(p_clinic uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_client uuid; v_identity uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  UPDATE luminix.appointments
     SET deposit_status = 'awaiting', deposit_disputed_at = now(), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment AND deposit_status = 'reported'
     AND status IN ('scheduled', 'confirmed')
  RETURNING clinic_client_id INTO v_client;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este sinal não está aguardando conferência.' USING ERRCODE = '55000';
  END IF;
  SELECT pr.identity_id INTO v_identity
    FROM luminix.clinic_clients c JOIN luminix.client_profiles pr ON pr.id = c.client_profile_id
   WHERE c.clinic_id = p_clinic AND c.id = v_client;
  IF v_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (p_clinic, 'client', 'bookings', v_identity, 'Sinal não confirmado',
      'Entre em contato com a clínica e envie o comprovante.', '/cliente/agenda');
  END IF;
END $$;
