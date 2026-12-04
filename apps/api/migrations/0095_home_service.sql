-- Atendimento a domicílio: o espaço liga a opção, escolhe os dias e uma taxa fixa de deslocamento
-- (pode ser zero) e marca quais serviços são feitos na casa da cliente. A cliente agenda
-- informando o endereço; a taxa entra no valor do atendimento (em "sob consulta" fica registrada à
-- parte, porque o total só é definido pelo espaço).

ALTER TABLE luminix.clinic_profiles
  ADD COLUMN home_fee_cents integer NOT NULL DEFAULT 0 CHECK (home_fee_cents BETWEEN 0 AND 1000000),
  ADD COLUMN home_days smallint[] NOT NULL DEFAULT '{}'
    CHECK (home_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]);
ALTER TABLE luminix.services ADD COLUMN home_available boolean NOT NULL DEFAULT false;
ALTER TABLE luminix.appointments
  ADD COLUMN at_home boolean NOT NULL DEFAULT false,
  ADD COLUMN home_address text CHECK (home_address IS NULL OR length(home_address) BETWEEN 8 AND 240),
  ADD COLUMN home_fee_cents integer NOT NULL DEFAULT 0 CHECK (home_fee_cents BETWEEN 0 AND 1000000),
  ADD CHECK (at_home = (home_address IS NOT NULL));

-- Dias marcados no cadastro (horários da clínica); sem nenhum marcado, todos os dias abertos.
CREATE FUNCTION luminix.onboarding_home_days(p_payload jsonb) RETURNS smallint[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(
    (SELECT array_agg((day.value->>'weekday')::smallint ORDER BY 1)
       FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_payload->'businessHours') = 'array'
              THEN p_payload->'businessHours' ELSE '[]'::jsonb END) AS day(value)
      WHERE day.value->>'homeVisit' = 'true' AND day.value->>'weekday' ~ '^[0-6]$'),
    ARRAY[0,1,2,3,4,5,6]::smallint[])
$$;
REVOKE ALL ON FUNCTION luminix.onboarding_home_days(jsonb) FROM PUBLIC;

UPDATE luminix.clinic_profiles p
   SET home_days = luminix.onboarding_home_days(d.payload)
  FROM luminix.onboarding_drafts d
 WHERE d.clinic_id = p.clinic_id AND p.home_service;

CREATE FUNCTION luminix.persist_completed_home_days() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed'
     AND NEW.payload->'clinic'->>'homeService' = 'true' THEN
    UPDATE luminix.clinic_profiles SET home_days = luminix.onboarding_home_days(NEW.payload)
     WHERE clinic_id = NEW.clinic_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.persist_completed_home_days() FROM PUBLIC;
CREATE TRIGGER persist_completed_home_days AFTER UPDATE ON luminix.onboarding_drafts
  FOR EACH ROW EXECUTE FUNCTION luminix.persist_completed_home_days();

CREATE FUNCTION luminix.save_home_service(
  p_clinic uuid, p_enabled boolean, p_fee integer, p_days smallint[]
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_enabled IS NULL
     OR p_fee IS NULL OR p_fee NOT BETWEEN 0 AND 1000000 OR p_days IS NULL
     OR NOT p_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]
     OR (p_enabled AND cardinality(p_days) = 0) THEN
    RAISE EXCEPTION 'Invalid home service' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  UPDATE luminix.clinic_profiles
     SET home_service = p_enabled, home_fee_cents = p_fee, home_days = p_days
   WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Complete onboarding first' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.save_home_service(uuid, boolean, integer, smallint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_home_service(uuid, boolean, integer, smallint[]) TO luminix_api;

CREATE FUNCTION luminix.set_service_home(p_clinic uuid, p_service uuid, p_available boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_available IS NULL THEN
    RAISE EXCEPTION 'Invalid service' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'service:manage');
  UPDATE luminix.services SET home_available = p_available
   WHERE clinic_id = p_clinic AND id = p_service;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid service' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_service_home(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_service_home(uuid, uuid, boolean) TO luminix_api;

-- Chamada logo depois de client_book_appointment, na mesma transação e antes de qualquer sinal ou
-- pagamento, para a taxa entrar no valor cobrado. created_at = now() garante que só vale para o
-- agendamento que acabou de nascer.
CREATE FUNCTION luminix.client_set_home_visit(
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
  UPDATE luminix.appointments
     SET at_home = true, home_address = v_address, home_fee_cents = v_fee,
         price_cents = CASE WHEN v_type = 'quote' THEN price_cents
                            ELSE coalesce(price_cents, 0) + v_fee END,
         list_price_cents = CASE WHEN v_type = 'quote' THEN list_price_cents
                                 ELSE coalesce(list_price_cents, 0) + v_fee END
   WHERE clinic_id = p_clinic AND id = p_appointment;
END $$;
REVOKE ALL ON FUNCTION luminix.client_set_home_visit(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_set_home_visit(uuid, uuid, uuid, text) TO luminix_api;

-- A página pública e o app do cliente passam a saber quem atende em casa.
ALTER FUNCTION luminix.public_clinic_projection(uuid, boolean)
  RENAME TO public_clinic_projection_base;
CREATE FUNCTION luminix.public_clinic_projection(p_clinic uuid, p_preview boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.public_clinic_projection_base(p_clinic, p_preview) || jsonb_build_object(
    'homeService', (SELECT jsonb_build_object('feeCents', p.home_fee_cents, 'days', p.home_days,
        'serviceIds', jsonb_agg(s.id))
      FROM luminix.clinic_profiles p
      JOIN luminix.services s ON s.clinic_id = p.clinic_id AND s.status = 'active' AND s.home_available
     WHERE p.clinic_id = p_clinic AND p.home_service AND cardinality(p.home_days) > 0
     GROUP BY p.clinic_id, p.home_fee_cents, p.home_days))
$$;
REVOKE ALL ON FUNCTION luminix.public_clinic_projection(uuid, boolean) FROM PUBLIC;
