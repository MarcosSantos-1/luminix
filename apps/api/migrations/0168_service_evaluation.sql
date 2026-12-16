-- Avaliação configurável depois do cadastro (Configurações → Avaliação): marca o serviço como
-- primeira visita. O cadastro inicial continua marcando pelo gatilho da 0062.
CREATE FUNCTION luminix.set_service_evaluation(p_clinic uuid, p_service uuid, p_evaluation boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_evaluation IS NULL THEN
    RAISE EXCEPTION 'Invalid evaluation' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'service:manage');
  UPDATE luminix.services SET is_evaluation = p_evaluation
    WHERE clinic_id = p_clinic AND id = p_service;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service not found' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_service_evaluation(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_service_evaluation(uuid, uuid, boolean) TO luminix_api;
