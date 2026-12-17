-- The record the team fills (staff_anamneses) and the one the client fills in the app are one
-- record seen from two sides: what either answered shows on the other, the newest answer wins and
-- nothing answered is asked again. A photo is optional for the team; the client area asks for it
-- only when it is still missing.

ALTER TABLE luminix.staff_anamneses
  ADD COLUMN photo_data text CHECK (
    photo_data IS NULL
    OR (photo_data LIKE 'data:image/jpeg;base64,%' AND length(photo_data) <= 400000));

-- Two version 2 records as one: the answers of both, the newest one's on a conflict. Records of
-- the first version (flat) cannot be merged: the newest wins.
CREATE FUNCTION luminix.merge_anamnesis(p_a jsonb, p_b jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
DECLARE v_new jsonb; v_old jsonb;
BEGIN
  IF p_a IS NULL OR jsonb_typeof(p_a) IS DISTINCT FROM 'object' THEN RETURN p_b; END IF;
  IF p_b IS NULL OR jsonb_typeof(p_b) IS DISTINCT FROM 'object' THEN RETURN p_a; END IF;
  IF coalesce(p_a->>'answeredAt', '') >= coalesce(p_b->>'answeredAt', '') THEN
    v_new := p_a; v_old := p_b;
  ELSE
    v_new := p_b; v_old := p_a;
  END IF;
  IF p_a->>'version' IS DISTINCT FROM '2' OR p_b->>'version' IS DISTINCT FROM '2' THEN
    RETURN v_new;
  END IF;
  RETURN v_new || jsonb_build_object(
    'level', greatest(coalesce((p_a->>'level')::int, 1), coalesce((p_b->>'level')::int, 1)),
    'answers', coalesce(v_old->'answers', '{}'::jsonb) || coalesce(v_new->'answers', '{}'::jsonb));
END $$;

-- The account record is the client's own and shared with other spaces: the team only fills what
-- is still unanswered there, never changes an answer she gave.
CREATE FUNCTION luminix.fill_anamnesis(p_base jsonb, p_extra jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  IF p_base IS NULL OR jsonb_typeof(p_base) IS DISTINCT FROM 'object' THEN RETURN p_extra; END IF;
  IF p_extra IS NULL OR jsonb_typeof(p_extra) IS DISTINCT FROM 'object'
    OR p_base->>'version' IS DISTINCT FROM '2' OR p_extra->>'version' IS DISTINCT FROM '2' THEN
    RETURN p_base;
  END IF;
  RETURN p_base || jsonb_build_object(
    'answers', coalesce(p_extra->'answers', '{}'::jsonb) || coalesce(p_base->'answers', '{}'::jsonb));
END $$;

-- What the team recorded reaches the record the client reads (hers alone, or the account one she
-- shares with the space), once she has an account linked to the record.
CREATE FUNCTION luminix.sync_staff_anamnesis_to_client(p_clinic uuid, p_client uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_cc luminix.clinic_clients%ROWTYPE; v_staff luminix.staff_anamneses%ROWTYPE;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  SELECT * INTO v_cc FROM luminix.clinic_clients
   WHERE clinic_id = p_clinic AND id = p_client
     AND client_profile_id IS NOT NULL AND client_removed_at IS NULL;
  IF FOUND THEN
    SELECT * INTO v_staff FROM luminix.staff_anamneses WHERE clinic_id = p_clinic AND id = p_client;
    IF FOUND THEN
      IF v_cc.anamnesis_shared THEN
        UPDATE luminix.client_profiles
           SET anamnesis = luminix.fill_anamnesis(anamnesis, v_staff.record),
               photo_data = coalesce(photo_data, v_staff.photo_data), updated_at = now()
         WHERE id = v_cc.client_profile_id;
      ELSE
        UPDATE luminix.clinic_clients
           SET client_anamnesis = luminix.merge_anamnesis(client_anamnesis, v_staff.record),
               client_photo_data = coalesce(client_photo_data, v_staff.photo_data),
               anamnesis_filled_by = coalesce(anamnesis_filled_by, 'staff')
         WHERE clinic_id = p_clinic AND id = p_client;
      END IF;
    END IF;
  END IF;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;
REVOKE ALL ON FUNCTION luminix.sync_staff_anamnesis_to_client(uuid, uuid) FROM PUBLIC;

-- Linking the record to an account (invite, confirmation link, sharing choice): the team's answers
-- come along.
CREATE FUNCTION luminix.on_client_link_sync() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.sync_staff_anamnesis_to_client(NEW.clinic_id, NEW.id);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION luminix.on_client_link_sync() FROM PUBLIC;
CREATE TRIGGER sync_staff_anamnesis
  AFTER UPDATE OF client_profile_id, client_removed_at, anamnesis_shared ON luminix.clinic_clients
  FOR EACH ROW WHEN (NEW.client_profile_id IS NOT NULL AND NEW.client_removed_at IS NULL
    AND (OLD.client_profile_id IS DISTINCT FROM NEW.client_profile_id
      OR OLD.client_removed_at IS NOT NULL
      OR OLD.anamnesis_shared IS DISTINCT FROM NEW.anamnesis_shared))
  EXECUTE FUNCTION luminix.on_client_link_sync();

-- The team saves its record (optionally with a photo) and, if the client already has an account,
-- it reaches her right away.
CREATE FUNCTION luminix.staff_save_client_anamnesis(p_clinic uuid, p_client uuid, p_record jsonb,
  p_photo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_photo IS NOT NULL AND (p_photo NOT LIKE 'data:image/jpeg;base64,%' OR length(p_photo) > 400000) THEN
    RAISE EXCEPTION 'Invalid anamnesis' USING ERRCODE = '22023';
  END IF;
  PERFORM luminix.staff_save_client_anamnesis(p_clinic, p_client, p_record);
  IF p_photo IS NOT NULL THEN
    UPDATE luminix.staff_anamneses SET photo_data = p_photo WHERE clinic_id = p_clinic AND id = p_client;
  END IF;
  PERFORM luminix.sync_staff_anamnesis_to_client(p_clinic, p_client);
END $$;
REVOKE ALL ON FUNCTION luminix.staff_save_client_anamnesis(uuid, uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.staff_save_client_anamnesis(uuid, uuid, jsonb, text) TO luminix_api;

-- The team sees what the client answered too (the newest answer of each question).
CREATE OR REPLACE FUNCTION luminix.clinic_client_anamnesis_record(p_clinic uuid, p_client uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.merge_anamnesis(
      (SELECT staff.record FROM luminix.staff_anamneses staff
        WHERE staff.clinic_id = c.clinic_id AND staff.id = c.id),
      CASE WHEN c.anamnesis_shared THEN p.anamnesis ELSE c.client_anamnesis END)
    FROM luminix.clinic_clients c
    LEFT JOIN luminix.client_profiles p ON p.id = c.client_profile_id
   WHERE c.clinic_id = p_clinic AND c.id = p_client
     AND p_clinic = luminix.current_clinic_id()
$$;

CREATE OR REPLACE FUNCTION luminix.clinic_client_anamnesis_summary(p_clinic uuid, p_client uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE WHEN r IS NULL THEN NULL ELSE jsonb_build_object(
      'level', r->'level', 'answeredAt', r->'answeredAt',
      'by', CASE
        WHEN EXISTS (SELECT FROM luminix.staff_anamneses staff
                      WHERE staff.clinic_id = c.clinic_id AND staff.id = c.id
                        AND coalesce(staff.record->>'answeredAt', '') >= coalesce(r->>'answeredAt', ''))
          THEN 'staff'
        WHEN c.anamnesis_shared THEN 'client'
        ELSE coalesce(c.anamnesis_filled_by, 'client') END)
    END
    FROM luminix.clinic_clients c,
         LATERAL (SELECT luminix.clinic_client_anamnesis_record(p_clinic, p_client) AS r) x
   WHERE c.clinic_id = p_clinic AND c.id = p_client
$$;
