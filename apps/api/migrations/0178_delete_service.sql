-- Removing a service for good. Only a service that never made history can go: any appointment,
-- package, voucher, gift or promotion that points at it blocks the removal (the caller then offers
-- to pause it instead). The links that are mere configuration (who does it, products used, rented
-- equipment) leave with it; if the delete is refused, they come back with the rolled-back block.
CREATE FUNCTION luminix.delete_service(p_clinic uuid, p_service uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid service' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'service:manage');
  PERFORM 1 FROM luminix.services WHERE clinic_id = p_clinic AND id = p_service FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service not found' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM luminix.services
      WHERE clinic_id = p_clinic AND status = 'active' AND id <> p_service) = 0 THEN
    RAISE EXCEPTION 'Keep at least one service' USING ERRCODE = '22023';
  END IF;
  BEGIN
    DELETE FROM luminix.professional_services WHERE clinic_id = p_clinic AND service_id = p_service;
    DELETE FROM luminix.service_supplies WHERE clinic_id = p_clinic AND service_id = p_service;
    DELETE FROM luminix.service_resources WHERE clinic_id = p_clinic AND service_id = p_service;
    DELETE FROM luminix.services WHERE clinic_id = p_clinic AND id = p_service;
  EXCEPTION WHEN foreign_key_violation THEN
    -- 55000 is answered to the panel as a 409 with this message.
    RAISE EXCEPTION 'Service in use' USING ERRCODE = '55000';
  END;
END $$;
REVOKE ALL ON FUNCTION luminix.delete_service(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.delete_service(uuid, uuid) TO luminix_api;
