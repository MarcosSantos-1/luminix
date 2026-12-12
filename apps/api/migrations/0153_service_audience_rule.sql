-- "Público atendido" do serviço passa a valer no agendamento. Até aqui só filtrava a profissional:
-- um serviço só para mulheres podia ser marcado para um homem. A regra fica no banco para cobrir
-- todos os caminhos (área da cliente, site, painel, WhatsApp, pacotes, presentes e vouchers).
CREATE FUNCTION luminix.check_service_audience(
  p_clinic uuid, p_service uuid, p_client uuid, p_require_sex boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_audience text; v_sex text;
BEGIN
  SELECT audience INTO v_audience FROM luminix.services
   WHERE clinic_id = p_clinic AND id = p_service;
  IF coalesce(v_audience, 'all') = 'all' OR p_client IS NULL THEN RETURN; END IF;
  SELECT coalesce(c.sex, luminix.anamnesis_field(p.anamnesis, 'sex')) INTO v_sex
    FROM luminix.clinic_clients c
    LEFT JOIN luminix.client_profiles p ON p.id = c.client_profile_id
   WHERE c.clinic_id = p_clinic AND c.id = p_client;
  IF v_sex IN ('female', 'male') THEN
    IF (v_audience = 'women') <> (v_sex = 'female') THEN
      RAISE EXCEPTION 'Service audience mismatch' USING ERRCODE = '55000';
    END IF;
  ELSIF p_require_sex THEN
    RAISE EXCEPTION 'Client sex required' USING ERRCODE = '55000';
  END IF;
END $$;

-- The team sees the person, so only the client's own booking needs the sex to be on record.
CREATE FUNCTION luminix.enforce_appointment_audience() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.check_service_audience(
    NEW.clinic_id, NEW.service_id, NEW.clinic_client_id, NEW.booking_source = 'client');
  RETURN NEW;
END $$;
CREATE TRIGGER enforce_audience BEFORE INSERT OR UPDATE OF service_id, clinic_client_id
  ON luminix.appointments FOR EACH ROW EXECUTE FUNCTION luminix.enforce_appointment_audience();

CREATE FUNCTION luminix.enforce_voucher_audience() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.service_id IS NOT NULL THEN
    PERFORM luminix.check_service_audience(
      NEW.clinic_id, NEW.service_id, NEW.clinic_client_id, false);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER enforce_audience BEFORE INSERT ON luminix.client_vouchers
  FOR EACH ROW EXECUTE FUNCTION luminix.enforce_voucher_audience();

REVOKE ALL ON FUNCTION luminix.check_service_audience(uuid, uuid, uuid, boolean),
  luminix.enforce_appointment_audience(), luminix.enforce_voucher_audience() FROM PUBLIC;

-- The public page says who each restricted service is for.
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
        'serviceIds', to_jsonb(ids.list))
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
