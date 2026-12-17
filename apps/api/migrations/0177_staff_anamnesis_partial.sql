-- The record the team fills is optional and may be partial: sex and birth date are no longer
-- demanded to keep what was answered (the client completes the rest in her own area). When they
-- are sent they must still be valid.
CREATE OR REPLACE FUNCTION luminix.staff_save_client_anamnesis(p_clinic uuid, p_client uuid, p_record jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_sex text := luminix.anamnesis_field(p_record, 'sex');
  v_birth text := luminix.anamnesis_field(p_record, 'birthDate');
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR jsonb_typeof(p_record) IS DISTINCT FROM 'object'
    OR p_record->>'version' IS DISTINCT FROM '2'
    OR coalesce(p_record->>'level', '') NOT IN ('1', '2', '3')
    OR jsonb_typeof(p_record->'answers') IS DISTINCT FROM 'object'
    OR (v_sex IS NOT NULL AND v_sex NOT IN ('female', 'male'))
    OR (v_birth IS NOT NULL AND v_birth !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN
    RAISE EXCEPTION 'Invalid anamnesis' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  PERFORM 1 FROM luminix.clinic_clients WHERE clinic_id = p_clinic AND id = p_client FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO luminix.staff_anamneses(clinic_id,id,record) VALUES(p_clinic,p_client,p_record)
    ON CONFLICT(clinic_id,id) DO UPDATE SET record = excluded.record;
END $$;
