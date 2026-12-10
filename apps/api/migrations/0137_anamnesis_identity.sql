-- Identification is asked only for complete records (level III) and waxing. Who has no CPF
-- (e.g. foreigners) sends a photo of a document, kept on the account. Additive.

ALTER TABLE luminix.client_profiles
  ADD COLUMN identity_document text CHECK (identity_document IS NULL OR
    (identity_document LIKE 'data:image/jpeg;base64,%' AND length(identity_document) <= 600000));

CREATE FUNCTION luminix.clinic_requires_identity(p_clinic uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.clinic_anamnesis_level(p_clinic) >= 3 OR EXISTS (
    SELECT 1 FROM luminix.services s
     WHERE s.clinic_id = p_clinic AND s.status = 'active'
       AND luminix.fold(coalesce(s.category, '') || ' ' || s.name) ~ '(depil|\mcera\M)')
$$;

CREATE FUNCTION luminix.client_has_identity_document()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM luminix.client_profiles
     WHERE identity_id = luminix.client_identity() AND identity_document IS NOT NULL)
$$;

CREATE FUNCTION luminix.client_save_identity_document(p_document text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE luminix.client_profiles SET identity_document = p_document, updated_at = now()
   WHERE identity_id = luminix.client_identity();
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile missing' USING ERRCODE = '22023'; END IF;
END $$;

CREATE OR REPLACE FUNCTION luminix.client_anamnesis_rules()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_object_agg(c.slug, jsonb_build_object(
      'hidden', coalesce(cp.anamnesis_hidden, '[]'::jsonb),
      'validityMonths', coalesce(cp.anamnesis_validity_months, 6),
      'requestedAt', cc.anamnesis_requested_at,
      'identityRequired', luminix.clinic_requires_identity(c.id),
      'discoveryPending',
        coalesce(cp.anamnesis_ask_discovery, true) AND cc.discovery_source IS NULL)), '{}'::jsonb)
    FROM luminix.client_profiles p
    JOIN luminix.clinic_clients cc ON cc.client_profile_id = p.id
      AND cc.status = 'active' AND cc.client_removed_at IS NULL
    JOIN luminix.clinics c ON c.id = cc.clinic_id AND c.status = 'active'
    LEFT JOIN luminix.clinic_profiles cp ON cp.clinic_id = c.id
   WHERE p.identity_id = luminix.client_identity()
$$;

-- Only for a space that asks for it, and only for a client who gave it a record.
CREATE FUNCTION luminix.staff_client_identity_document(p_clinic uuid, p_client uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT p.identity_document
    FROM luminix.clinic_clients cc
    JOIN luminix.client_profiles p ON p.id = cc.client_profile_id
   WHERE cc.clinic_id = p_clinic AND cc.id = p_client AND cc.client_removed_at IS NULL
     AND (cc.anamnesis_shared OR cc.client_anamnesis IS NOT NULL)
     AND luminix.clinic_requires_identity(p_clinic));
END $$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'luminix.clinic_requires_identity(uuid)', 'luminix.client_has_identity_document()',
    'luminix.client_save_identity_document(text)',
    'luminix.staff_client_identity_document(uuid, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO luminix_api', fn);
  END LOOP;
END $$;
