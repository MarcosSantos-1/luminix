-- Domicílio, segunda parte (ADR-046):
-- 1. Todo pedido em casa chega como "agendado" (aguardando o espaço aprovar), mesmo em serviço de
--    confirmação imediata: o espaço confere endereço e deslocamento antes de valer.
-- 2. Em equipe com mais de uma pessoa que atende, só quem tem "vai até a cliente" recebe pedidos em
--    casa. Com uma pessoa só, a configuração do espaço já vale para ela.

ALTER TABLE luminix.professionals ADD COLUMN home_visits boolean NOT NULL DEFAULT false;

CREATE FUNCTION luminix.set_professional_home(p_clinic uuid, p_professional uuid, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Invalid professional' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'professional:manage');
  UPDATE luminix.professionals SET home_visits = p_enabled
   WHERE clinic_id = p_clinic AND id = p_professional AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid professional' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_professional_home(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_professional_home(uuid, uuid, boolean) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.client_set_home_visit(
  p_clinic uuid, p_client uuid, p_appointment uuid, p_address text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row luminix.appointments%ROWTYPE; v_fee integer; v_days smallint[]; v_type text;
        v_address text := btrim(coalesce(p_address, ''));
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  IF length(v_address) NOT BETWEEN 8 AND 240 THEN
    RAISE EXCEPTION 'Invalid address' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment AND clinic_client_id = p_client
     AND booking_source = 'client' AND created_at = now() AND NOT at_home FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
  SELECT p.home_fee_cents, p.home_days, s.price_type INTO v_fee, v_days, v_type
    FROM luminix.clinic_profiles p
    JOIN luminix.services s ON s.clinic_id = p.clinic_id AND s.id = v_row.service_id
   WHERE p.clinic_id = p_clinic AND p.home_service AND s.home_available;
  IF NOT FOUND OR NOT extract(dow FROM v_row.starts_at AT TIME ZONE 'America/Sao_Paulo')::smallint
       = ANY (v_days) THEN
    RAISE EXCEPTION 'Home service unavailable' USING ERRCODE = '22023';
  END IF;
  -- Equipe: a pessoa escolhida precisa ir até a cliente (com uma pessoa só, vale a do espaço).
  IF v_row.professional_id IS NOT NULL
     AND (SELECT count(*) FROM luminix.professionals
           WHERE clinic_id = p_clinic AND status = 'active' AND attends) > 1
     AND NOT EXISTS (SELECT 1 FROM luminix.professionals
           WHERE clinic_id = p_clinic AND id = v_row.professional_id AND home_visits) THEN
    RAISE EXCEPTION 'Home service unavailable' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.appointments
     SET at_home = true, home_address = v_address, home_fee_cents = v_fee,
         -- Em casa sempre espera a aprovação do espaço.
         status = 'scheduled',
         price_cents = CASE WHEN v_type = 'quote' THEN price_cents
                            ELSE coalesce(price_cents, 0) + v_fee END,
         list_price_cents = CASE WHEN v_type = 'quote' THEN list_price_cents
                                 ELSE coalesce(list_price_cents, 0) + v_fee END
   WHERE clinic_id = p_clinic AND id = p_appointment;
END $$;
