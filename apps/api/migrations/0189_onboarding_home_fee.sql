-- Onboarding: a taxa de deslocamento do atendimento em domicílio passa a ser escolhida no
-- cadastro (pode ficar zerada) e é gravada ao concluir, junto com o resto do domicílio.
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
  -- Taxa de deslocamento escolhida no cadastro (zero é sem taxa).
  IF coalesce(v_payload->'clinic'->>'homeFeeCents', '') ~ '^[0-9]{1,7}$'
     AND (v_payload->'clinic'->>'homeFeeCents')::integer <= 1000000 THEN
    UPDATE luminix.clinic_profiles
       SET home_fee_cents = (v_payload->'clinic'->>'homeFeeCents')::integer
     WHERE clinic_id = p_clinic;
  END IF;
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
