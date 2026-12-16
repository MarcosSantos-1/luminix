-- Confirmation screen kept asking for a health record already filled: the link read the record
-- outside its space, so it always found none. Claiming also brings her account record along.

CREATE OR REPLACE FUNCTION luminix.read_appointment_link(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_result jsonb;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN RETURN NULL; END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() THEN RETURN NULL; END IF;
  IF v_link.opened_at IS NULL THEN
    UPDATE luminix.appointment_links SET opened_at = now()
     WHERE clinic_id = v_link.clinic_id AND appointment_id = v_link.appointment_id;
  END IF;
  -- The record lookup only answers for the current space.
  PERFORM set_config('luminix.clinic_id', v_link.clinic_id::text, true);
  SELECT jsonb_build_object(
      'answer', v_link.answer,
      'clinic', jsonb_build_object(
        'name', c.name,
        'slug', CASE WHEN p.public_enabled THEN c.slug END,
        'theme', st.theme,
        'logoKey', logo.large_object_key,
        'whatsapp', CASE WHEN p.public_contacts THEN p.whatsapp_phone END,
        'address', CASE WHEN p.public_address THEN nullif(concat_ws(' · ',
            nullif(concat_ws(', ', l.address_line, l.address_number), ''),
            nullif(concat_ws(' - ', l.city, l.state), '')), '') END),
      'appointment', jsonb_build_object(
        'firstName', split_part(btrim(cc.display_name), ' ', 1),
        'service', s.name,
        'professional', pr.display_name,
        'startsAt', a.starts_at,
        'endsAt', a.ends_at,
        'status', a.status,
        'cancelUntil', luminix.appointment_cancel_until(a.clinic_id, a.id),
        'awaitingDeposit', a.deposit_status IS NOT DISTINCT FROM 'awaiting'
          OR a.deposit_status IS NOT DISTINCT FROM 'reported'),
      'anamnesis', jsonb_build_object(
        'requiredLevel', luminix.clinic_anamnesis_level(a.clinic_id),
        'record', luminix.clinic_client_anamnesis_summary(a.clinic_id, a.clinic_client_id)))
    INTO v_result
    FROM luminix.appointments a
    JOIN luminix.clinics c ON c.id = a.clinic_id
    JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
    JOIN luminix.clinic_clients cc ON cc.clinic_id = a.clinic_id AND cc.id = a.clinic_client_id
    LEFT JOIN luminix.professionals pr ON pr.clinic_id = a.clinic_id AND pr.id = a.professional_id
    LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = a.clinic_id
    LEFT JOIN luminix.media_assets logo ON logo.clinic_id = a.clinic_id
      AND logo.id = p.logo_asset_id AND logo.status = 'ready'
    LEFT JOIN luminix.clinic_settings st ON st.clinic_id = a.clinic_id
    LEFT JOIN LATERAL (
      SELECT address_line, address_number, city, state FROM luminix.locations
       WHERE clinic_id = a.clinic_id ORDER BY is_primary DESC LIMIT 1
    ) l ON true
   WHERE a.clinic_id = v_link.clinic_id AND a.id = v_link.appointment_id;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION luminix.client_claim_from_link(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_profile luminix.client_profiles%ROWTYPE;
  v_client luminix.clinic_clients%ROWTYPE; v_slug text;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  SELECT * INTO v_profile FROM luminix.client_profiles WHERE identity_id = luminix.client_identity();
  IF NOT FOUND OR v_profile.display_name IS NULL THEN
    RAISE EXCEPTION 'Profile missing' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() OR v_link.answer IS NOT DISTINCT FROM 'canceled' THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM set_config('luminix.clinic_id', v_link.clinic_id::text, true);
  SELECT cc.* INTO v_client FROM luminix.appointments a
    JOIN luminix.clinic_clients cc ON cc.clinic_id = a.clinic_id AND cc.id = a.clinic_client_id
   WHERE a.clinic_id = v_link.clinic_id AND a.id = v_link.appointment_id
     AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
   FOR UPDATE OF cc;
  SELECT slug INTO v_slug FROM luminix.clinics WHERE id = v_link.clinic_id AND status = 'active';
  IF v_client.id IS NULL OR v_slug IS NULL OR v_client.status <> 'active' THEN
    RAISE EXCEPTION 'Appointment closed' USING ERRCODE = '55000';
  END IF;
  IF v_client.client_profile_id IS DISTINCT FROM v_profile.id THEN
    IF v_client.client_profile_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM luminix.clinic_clients
       WHERE clinic_id = v_link.clinic_id AND client_profile_id = v_profile.id) THEN
      RAISE EXCEPTION 'Already client' USING ERRCODE = '55000';
    END IF;
  END IF;
  -- First link of a record the space created: her account record comes along, as when she books
  -- on the site. A record already filled there, or a choice already made, is left as it is.
  UPDATE luminix.clinic_clients
     SET anamnesis_shared = true,
         sex = coalesce(luminix.anamnesis_field(v_profile.anamnesis, 'sex'), sex),
         birth_date = coalesce(luminix.anamnesis_field(v_profile.anamnesis, 'birthDate')::date, birth_date)
   WHERE clinic_id = v_link.clinic_id AND id = v_client.id AND v_client.client_profile_id IS NULL
     AND v_client.client_anamnesis IS NULL AND v_profile.anamnesis IS NOT NULL;
  UPDATE luminix.clinic_clients
     SET client_profile_id = v_profile.id, client_removed_at = NULL,
         contact_email = coalesce(contact_email, v_profile.contact_email), updated_at = now()
   WHERE clinic_id = v_link.clinic_id AND id = v_client.id;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN jsonb_build_object('slug', v_slug, 'appointmentId', v_link.appointment_id);
END $$;
