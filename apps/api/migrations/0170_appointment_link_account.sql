-- Confirmation screen: whose visit is this? Before she confirms, moves or cancels, the page says
-- which account holds it and lets her switch. Reads only; nothing is linked here.

-- The link is the credential: whether the visit's record already has an account, and a masked
-- address so she knows which one to use.
CREATE FUNCTION luminix.appointment_link_account(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_profile uuid; v_email text;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() THEN
    RETURN NULL;
  END IF;
  PERFORM set_config('luminix.clinic_id', v_link.clinic_id::text, true);
  SELECT cc.client_profile_id INTO v_profile FROM luminix.appointments a
    JOIN luminix.clinic_clients cc ON cc.clinic_id = a.clinic_id AND cc.id = a.clinic_client_id
   WHERE a.clinic_id = v_link.clinic_id AND a.id = v_link.appointment_id;
  SELECT contact_email INTO v_email FROM luminix.client_profiles WHERE id = v_profile;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN jsonb_build_object(
    'hasAccount', v_profile IS NOT NULL,
    'emailHint', CASE WHEN position('@' IN coalesce(v_email, '')) > 1
      THEN left(split_part(v_email, '@', 1), 2) || '•••@' || split_part(v_email, '@', 2) END);
END $$;
REVOKE ALL ON FUNCTION luminix.appointment_link_account(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.appointment_link_account(bytea) TO luminix_api;

-- For the signed-in person: 'mine', 'available' (claim would link it) or 'other'. Same rules as
-- client_claim_from_link.
CREATE FUNCTION luminix.client_link_ownership(p_hash bytea)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_me uuid; v_owner uuid; v_result text;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  SELECT id INTO v_me FROM luminix.client_profiles WHERE identity_id = luminix.client_identity();
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM set_config('luminix.clinic_id', v_link.clinic_id::text, true);
  SELECT cc.client_profile_id INTO v_owner FROM luminix.appointments a
    JOIN luminix.clinic_clients cc ON cc.clinic_id = a.clinic_id AND cc.id = a.clinic_client_id
   WHERE a.clinic_id = v_link.clinic_id AND a.id = v_link.appointment_id;
  v_result := CASE
    WHEN v_owner IS NOT NULL THEN CASE WHEN v_owner = v_me THEN 'mine' ELSE 'other' END
    WHEN EXISTS (SELECT 1 FROM luminix.clinic_clients
                  WHERE clinic_id = v_link.clinic_id AND client_profile_id = v_me) THEN 'other'
    ELSE 'available' END;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION luminix.client_link_ownership(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_link_ownership(bytea) TO luminix_api;
