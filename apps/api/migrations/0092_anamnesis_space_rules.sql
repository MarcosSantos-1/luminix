-- Anamnesis rules per space: optional steps turned off, how long an answer stays valid, an
-- on-demand "answer again" request and "how did you find us" (ADR-030 revision 2026-12-03).
-- Additive: new columns and functions; replaced functions keep their grants.

ALTER TABLE luminix.clinic_profiles
  ADD COLUMN anamnesis_hidden jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(anamnesis_hidden) = 'array' AND jsonb_array_length(anamnesis_hidden) <= 10),
  ADD COLUMN anamnesis_validity_months smallint NOT NULL DEFAULT 6
    CHECK (anamnesis_validity_months IN (0, 3, 6, 12)),
  ADD COLUMN anamnesis_ask_discovery boolean NOT NULL DEFAULT true;

ALTER TABLE luminix.clinic_clients
  ADD COLUMN anamnesis_requested_at timestamptz,
  ADD COLUMN discovery_source text CHECK (discovery_source IS NULL OR discovery_source IN
    ('instagram', 'google', 'facebook', 'tiktok', 'whatsapp', 'friend', 'street', 'other'));

CREATE OR REPLACE FUNCTION luminix.clinic_anamnesis_settings(p_clinic uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'level', p.anamnesis_level,
    'suggestedLevel', luminix.clinic_suggested_anamnesis_level(p_clinic),
    'effectiveLevel', luminix.clinic_anamnesis_level(p_clinic),
    'extra', coalesce(p.anamnesis_extra, '[]'::jsonb),
    'hidden', coalesce(p.anamnesis_hidden, '[]'::jsonb),
    'validityMonths', coalesce(p.anamnesis_validity_months, 6),
    'askDiscovery', coalesce(p.anamnesis_ask_discovery, true))
    FROM (SELECT p_clinic AS clinic_id) c
    LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.clinic_id
   WHERE p_clinic = luminix.current_clinic_id()
$$;

CREATE FUNCTION luminix.save_clinic_anamnesis_rules(
  p_clinic uuid, p_hidden jsonb, p_validity smallint, p_discovery boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR jsonb_typeof(p_hidden) IS DISTINCT FROM 'array'
    OR p_validity IS NULL OR p_validity NOT IN (0, 3, 6, 12) OR p_discovery IS NULL
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_hidden) h(step) WHERE step NOT IN
      ('health', 'medications', 'body', 'habits', 'activity', 'skin', 'procedures', 'goals')) THEN
    RAISE EXCEPTION 'Invalid anamnesis settings' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.clinic_profiles
     SET anamnesis_hidden = p_hidden, anamnesis_validity_months = p_validity,
         anamnesis_ask_discovery = p_discovery
   WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Complete onboarding first' USING ERRCODE = '22023';
  END IF;
END $$;

-- What a linked client needs to know about each of her spaces.
CREATE FUNCTION luminix.client_anamnesis_rules()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_object_agg(c.slug, jsonb_build_object(
      'hidden', coalesce(cp.anamnesis_hidden, '[]'::jsonb),
      'validityMonths', coalesce(cp.anamnesis_validity_months, 6),
      'requestedAt', cc.anamnesis_requested_at,
      'discoveryPending',
        coalesce(cp.anamnesis_ask_discovery, true) AND cc.discovery_source IS NULL)), '{}'::jsonb)
    FROM luminix.client_profiles p
    JOIN luminix.clinic_clients cc ON cc.client_profile_id = p.id
      AND cc.status = 'active' AND cc.client_removed_at IS NULL
    JOIN luminix.clinics c ON c.id = cc.clinic_id AND c.status = 'active'
    LEFT JOIN luminix.clinic_profiles cp ON cp.clinic_id = c.id
   WHERE p.identity_id = luminix.client_identity()
$$;

CREATE FUNCTION luminix.client_set_discovery(p_slug text, p_source text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE luminix.clinic_clients cc SET discovery_source = coalesce(cc.discovery_source, p_source)
    FROM luminix.clinics c, luminix.client_profiles p
   WHERE c.id = cc.clinic_id AND c.slug = p_slug AND p.id = cc.client_profile_id
     AND p.identity_id = luminix.client_identity() AND cc.client_removed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Space not linked' USING ERRCODE = '22023'; END IF;
END $$;

DROP FUNCTION luminix.client_clinic_scope(text);
CREATE FUNCTION luminix.client_clinic_scope(p_slug text)
RETURNS TABLE (clinic_id uuid, clinic_client_id uuid, client_sex text, required_level smallint,
  anamnesis jsonb, has_photo boolean, hidden_steps jsonb, validity_months smallint,
  requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.id, cc.id,
         coalesce(cc.sex, CASE WHEN cc.anamnesis_shared THEN luminix.anamnesis_field(p.anamnesis, 'sex') END),
         luminix.clinic_anamnesis_level(c.id),
         CASE WHEN cc.anamnesis_shared THEN p.anamnesis ELSE cc.client_anamnesis END,
         CASE WHEN cc.anamnesis_shared THEN p.photo_data IS NOT NULL ELSE cc.client_photo_data IS NOT NULL END,
         coalesce(cp.anamnesis_hidden, '[]'::jsonb),
         coalesce(cp.anamnesis_validity_months, 6::smallint),
         cc.anamnesis_requested_at
    FROM luminix.client_profiles p
    JOIN luminix.clinic_clients cc ON cc.client_profile_id = p.id
      AND cc.status = 'active' AND cc.client_removed_at IS NULL
    JOIN luminix.clinics c ON c.id = cc.clinic_id AND c.status = 'active'
    LEFT JOIN luminix.clinic_profiles cp ON cp.clinic_id = c.id
   WHERE p.identity_id = luminix.client_identity() AND c.slug = p_slug
$$;

-- The team asks for a new answer; answers given after this moment satisfy it.
CREATE FUNCTION luminix.staff_request_anamnesis(p_clinic uuid, p_client uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '42501';
  END IF;
  UPDATE luminix.clinic_clients SET anamnesis_requested_at = now()
   WHERE clinic_id = p_clinic AND id = p_client AND client_profile_id IS NOT NULL
     AND client_removed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client has no app account' USING ERRCODE = '22023'; END IF;
END $$;

CREATE FUNCTION luminix.staff_client_anamnesis_extra(p_clinic uuid, p_client uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('discoverySource', cc.discovery_source,
      'requestedAt', cc.anamnesis_requested_at, 'hasAccount', cc.client_profile_id IS NOT NULL)
    FROM luminix.clinic_clients cc
   WHERE p_clinic = luminix.current_clinic_id() AND cc.clinic_id = p_clinic AND cc.id = p_client
$$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'luminix.save_clinic_anamnesis_rules(uuid, jsonb, smallint, boolean)',
    'luminix.client_anamnesis_rules()', 'luminix.client_set_discovery(text, text)',
    'luminix.client_clinic_scope(text)', 'luminix.staff_request_anamnesis(uuid, uuid)',
    'luminix.staff_client_anamnesis_extra(uuid, uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO luminix_api', fn);
  END LOOP;
END $$;
