-- Só a domicílio: o espaço atende na casa da cliente e não tem ponto físico. Todos os serviços e
-- todas as pessoas da equipe vão até a cliente, todos os dias abertos valem para domicílio e a
-- cliente não vê a opção "No espaço" ao agendar.
ALTER TABLE luminix.clinic_profiles ADD COLUMN home_only boolean NOT NULL DEFAULT false;

-- Quem já atende a domicílio e salvou o cadastro sem rua não tem onde receber clientes.
UPDATE luminix.clinic_profiles p SET home_only = true
 WHERE p.home_service AND NOT EXISTS (
   SELECT 1 FROM luminix.locations l
    WHERE l.clinic_id = p.clinic_id AND l.is_primary AND l.address_line IS NOT NULL);

-- Onboarding: além do que já gravava, liga "só a domicílio" quando o rascunho diz que não há
-- espaço físico.
CREATE OR REPLACE FUNCTION luminix.apply_onboarding_home(p_clinic uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_payload jsonb; v_only boolean;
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
  v_only := v_payload->'clinic'->>'noPhysicalAddress' = 'true';
  -- Sem espaço físico, o que não foi desmarcado conta como domicílio (serviços criados depois da
  -- escolha não trazem a marca).
  UPDATE luminix.services s SET home_available = true
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_payload->'services') = 'array'
           THEN v_payload->'services' ELSE '[]'::jsonb END) AS item(value)
   WHERE s.clinic_id = p_clinic
     AND (item.value->>'homeAvailable' = 'true'
          OR (v_only AND item.value->>'homeAvailable' IS DISTINCT FROM 'false'))
     AND item.value->>'id' ~ '^[0-9a-fA-F-]{36}$' AND s.id = (item.value->>'id')::uuid;
  UPDATE luminix.professionals p SET home_visits = true
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_payload->'professionals') = 'array'
           THEN v_payload->'professionals' ELSE '[]'::jsonb END) AS item(value)
   WHERE p.clinic_id = p_clinic
     AND (item.value->>'homeVisit' = 'true'
          OR (v_only AND item.value->>'homeVisit' IS DISTINCT FROM 'false'))
     AND item.value->>'id' ~ '^[0-9a-fA-F-]{36}$' AND p.id = (item.value->>'id')::uuid;
  IF v_only THEN
    -- Todo dia aberto é dia de domicílio; o horário de funcionamento é que limita.
    UPDATE luminix.clinic_profiles
       SET home_only = true, home_days = ARRAY[0,1,2,3,4,5,6]::smallint[]
     WHERE clinic_id = p_clinic;
  END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.apply_onboarding_home(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.apply_onboarding_home(uuid) TO luminix_api;

-- Configurações: ligar põe todos os serviços ativos e a equipe que atende em domicílio, e libera
-- todos os dias (o horário de funcionamento continua limitando). Desligar não mexe neles.
CREATE FUNCTION luminix.set_home_only(p_clinic uuid, p_enabled boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Invalid home only' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  IF p_enabled AND NOT EXISTS (SELECT 1 FROM luminix.clinic_profiles
                                WHERE clinic_id = p_clinic AND home_service) THEN
    RAISE EXCEPTION 'Home service off' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.clinic_profiles
     SET home_only = p_enabled,
         home_days = CASE WHEN p_enabled THEN ARRAY[0,1,2,3,4,5,6]::smallint[] ELSE home_days END
   WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Complete onboarding first' USING ERRCODE = '22023'; END IF;
  IF p_enabled THEN
    UPDATE luminix.services SET home_available = true
     WHERE clinic_id = p_clinic AND status = 'active' AND NOT home_available;
    UPDATE luminix.professionals SET home_visits = true
     WHERE clinic_id = p_clinic AND status = 'active' AND attends AND NOT home_visits;
  END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_home_only(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_home_only(uuid, boolean) TO luminix_api;

-- Página pública: "homeOnly" avisa o agendamento para não oferecer "No espaço".
CREATE OR REPLACE FUNCTION luminix.public_clinic_projection(p_clinic uuid, p_preview boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT base.data || jsonb_build_object(
    'services', coalesce((SELECT jsonb_agg(CASE WHEN svc.audience IN ('women', 'men')
          THEN item.value || jsonb_build_object('audience', svc.audience) ELSE item.value END
        ORDER BY item.position)
      FROM jsonb_array_elements(base.data->'services') WITH ORDINALITY item(value, position)
      LEFT JOIN luminix.services svc
        ON svc.clinic_id = p_clinic AND svc.id = (item.value->>'id')::uuid), '[]'::jsonb),
    'homeService', (SELECT jsonb_build_object('feeCents', p.home_fee_cents, 'days', p.home_days,
        'serviceIds', to_jsonb(ids.list), 'homeOnly', p.home_only)
      FROM luminix.clinic_profiles p
      CROSS JOIN LATERAL (SELECT luminix.home_service_ids(p_clinic) AS list) ids
     WHERE p.clinic_id = p_clinic AND p.home_service AND cardinality(p.home_days) > 0
       AND cardinality(ids.list) > 0),
    'linksAvatarKey', (SELECT m.large_object_key FROM luminix.clinic_profiles p
      JOIN luminix.media_assets m ON m.clinic_id = p.clinic_id
        AND m.id::text = p.public_showcase->>'linksAvatar'
        AND m.kind = 'public_photo' AND m.status = 'ready'
     WHERE p.clinic_id = p_clinic),
    'spaceCategory', (SELECT nullif(p.public_showcase->>'spaceCategory', '')
      FROM luminix.clinic_profiles p WHERE p.clinic_id = p_clinic))
    FROM (SELECT luminix.public_clinic_projection_base(p_clinic, p_preview) AS data) base
   WHERE base.data IS NOT NULL
$$;
