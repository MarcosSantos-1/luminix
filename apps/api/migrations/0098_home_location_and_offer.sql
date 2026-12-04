-- Domicílio, terceira parte (ADR-046):
-- 1. O endereço escolhido na busca do Google guarda o ponto (lat/lng) no atendimento, para o mapa
--    e a distância no painel.
-- 2. A página pública só oferece "Na minha casa" para serviços que alguém da equipe faz em casa
--    (com uma pessoa só, vale a configuração do espaço).
-- 3. O que o onboarding marcou (serviços em casa e quem vai até a cliente) é gravado ao concluir.

ALTER TABLE luminix.appointments
  ADD COLUMN home_lat double precision CHECK (home_lat IS NULL OR home_lat BETWEEN -90 AND 90),
  ADD COLUMN home_lng double precision CHECK (home_lng IS NULL OR home_lng BETWEEN -180 AND 180),
  ADD CHECK ((home_lat IS NULL) = (home_lng IS NULL)),
  ADD CHECK (home_lat IS NULL OR at_home);

-- Logo depois de client_set_home_visit, na mesma transação do agendamento.
CREATE FUNCTION luminix.client_set_home_point(
  p_clinic uuid, p_client uuid, p_appointment uuid, p_lat double precision, p_lng double precision
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90
     OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Invalid point' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.appointments SET home_lat = p_lat, home_lng = p_lng
   WHERE clinic_id = p_clinic AND id = p_appointment AND clinic_client_id = p_client
     AND booking_source = 'client' AND created_at = now() AND at_home;
  IF NOT FOUND THEN RAISE EXCEPTION 'Appointment not found' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.client_set_home_point(uuid, uuid, uuid, double precision, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_set_home_point(uuid, uuid, uuid, double precision, double precision) TO luminix_api;

-- Serviços que de fato podem ir até a cliente: marcados em casa e, numa equipe de várias
-- pessoas, feitos por alguém que vai até a casa (quem faz o serviço, ou qualquer uma quando o
-- serviço não tem ninguém ligado).
CREATE FUNCTION luminix.home_service_ids(p_clinic uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH team AS (
    SELECT id, home_visits FROM luminix.professionals
     WHERE clinic_id = p_clinic AND status = 'active' AND attends
  )
  SELECT coalesce(array_agg(s.id ORDER BY s.id), '{}')
    FROM luminix.services s
   WHERE s.clinic_id = p_clinic AND s.status = 'active' AND s.home_available
     AND ((SELECT count(*) FROM team) <= 1 OR EXISTS (
       SELECT 1 FROM team t
        WHERE t.home_visits AND (
          NOT EXISTS (SELECT 1 FROM luminix.professional_services x
                       WHERE x.clinic_id = p_clinic AND x.service_id = s.id)
          OR EXISTS (SELECT 1 FROM luminix.professional_services x
                      WHERE x.clinic_id = p_clinic AND x.service_id = s.id
                        AND x.professional_id = t.id))))
$$;
REVOKE ALL ON FUNCTION luminix.home_service_ids(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.home_service_ids(uuid) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.public_clinic_projection(p_clinic uuid, p_preview boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.public_clinic_projection_base(p_clinic, p_preview) || jsonb_build_object(
    'homeService', (SELECT jsonb_build_object('feeCents', p.home_fee_cents, 'days', p.home_days,
        'serviceIds', to_jsonb(ids.list))
      FROM luminix.clinic_profiles p
      CROSS JOIN LATERAL (SELECT luminix.home_service_ids(p_clinic) AS list) ids
     WHERE p.clinic_id = p_clinic AND p.home_service AND cardinality(p.home_days) > 0
       AND cardinality(ids.list) > 0))
$$;

-- Onboarding: o rascunho concluído leva "homeAvailable" nos serviços e "homeVisit" nas pessoas
-- (mesmos ids gravados pelo complete_onboarding). Chamada pela API logo depois de concluir.
CREATE FUNCTION luminix.apply_onboarding_home(p_clinic uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_payload jsonb;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'onboarding:manage');
  SELECT payload INTO v_payload FROM luminix.onboarding_drafts
   WHERE clinic_id = p_clinic AND status = 'completed';
  IF v_payload IS NULL OR v_payload->'clinic'->>'homeService' IS DISTINCT FROM 'true' THEN
    RETURN;
  END IF;
  UPDATE luminix.services s SET home_available = true
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_payload->'services') = 'array'
           THEN v_payload->'services' ELSE '[]'::jsonb END) AS item(value)
   WHERE s.clinic_id = p_clinic AND item.value->>'homeAvailable' = 'true'
     AND item.value->>'id' ~ '^[0-9a-fA-F-]{36}$' AND s.id = (item.value->>'id')::uuid;
  UPDATE luminix.professionals p SET home_visits = true
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_payload->'professionals') = 'array'
           THEN v_payload->'professionals' ELSE '[]'::jsonb END) AS item(value)
   WHERE p.clinic_id = p_clinic AND item.value->>'homeVisit' = 'true'
     AND item.value->>'id' ~ '^[0-9a-fA-F-]{36}$' AND p.id = (item.value->>'id')::uuid;
END $$;
REVOKE ALL ON FUNCTION luminix.apply_onboarding_home(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.apply_onboarding_home(uuid) TO luminix_api;
