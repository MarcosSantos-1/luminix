-- "Não sou eu" no longer closes or empties the link: it only warns the team (push and panel).
CREATE OR REPLACE FUNCTION luminix.answer_appointment_link(p_hash bytea, p_answer text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_row luminix.appointments%ROWTYPE;
  v_late boolean := false;
BEGIN
  IF p_answer IS NULL OR p_answer NOT IN ('confirmed', 'reschedule', 'not_me', 'canceled') THEN
    RAISE EXCEPTION 'Invalid answer' USING ERRCODE = '22023';
  END IF;
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash FOR UPDATE;
  IF NOT FOUND OR v_link.expires_at <= now() OR v_link.answer IS NOT DISTINCT FROM 'canceled' THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = v_link.clinic_id AND id = v_link.appointment_id FOR UPDATE;
  IF p_answer <> 'not_me' AND (v_row.status NOT IN ('scheduled', 'confirmed') OR v_row.starts_at <= now()) THEN
    RAISE EXCEPTION 'Appointment closed' USING ERRCODE = '55000';
  END IF;
  IF p_answer = 'canceled' THEN
    IF v_row.deposit_status IS DISTINCT FROM 'awaiting' AND EXISTS (
      SELECT 1 FROM luminix.booking_policies
       WHERE clinic_id = v_row.clinic_id AND NOT allow_client_cancellation) THEN
      RAISE EXCEPTION 'Cancellation closed' USING ERRCODE = 'P0001';
    END IF;
    v_late := luminix.appointment_cancel_until(v_row.clinic_id, v_row.id) IS NULL;
    UPDATE luminix.appointments
       SET status = 'canceled', status_note = 'Cancelado pela cliente pelo link de confirmação',
           canceled_at = coalesce(canceled_at, now()),
           cancellation_origin = CASE WHEN v_late THEN 'client_request' ELSE cancellation_origin END,
           updated_at = now()
     WHERE clinic_id = v_row.clinic_id AND id = v_row.id;
  END IF;
  IF p_answer = 'confirmed' AND v_row.status = 'scheduled'
     AND v_row.deposit_status IS NULL THEN
    UPDATE luminix.appointments SET status = 'confirmed', updated_at = now()
     WHERE clinic_id = v_row.clinic_id AND id = v_row.id;
  END IF;
  UPDATE luminix.appointment_links
     SET answer = p_answer, answered_at = now()
   WHERE clinic_id = v_link.clinic_id AND appointment_id = v_link.appointment_id;
  -- "Não sou eu" only warns the team.
  IF p_answer = 'not_me' AND v_link.answer IS DISTINCT FROM 'not_me' THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, title, body, url)
    SELECT v_row.clinic_id, 'staff', 'presence', 'Confira o celular da cliente',
           'Quem recebeu o aviso de ' || cc.display_name || ' disse que não é ela.', '/'
      FROM luminix.clinic_clients cc
     WHERE cc.clinic_id = v_row.clinic_id AND cc.id = v_row.clinic_client_id;
  END IF;
  RETURN jsonb_build_object('answer', p_answer);
END $$;

CREATE OR REPLACE FUNCTION luminix.read_appointment_link(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_result jsonb;
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN RETURN NULL; END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() THEN RETURN NULL; END IF;
  IF v_link.opened_at IS NULL THEN
    UPDATE luminix.appointment_links SET opened_at = now()
     WHERE clinic_id = v_link.clinic_id AND appointment_id = v_link.appointment_id;
  END IF;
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
  RETURN v_result;
END $$;

CREATE OR REPLACE FUNCTION luminix.appointment_link_terms(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.appointment_links%ROWTYPE; v_result jsonb;
  v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN RETURN NULL; END IF;
  SELECT * INTO v_link FROM luminix.appointment_links WHERE token_hash = p_hash;
  IF NOT FOUND OR v_link.expires_at <= now() THEN RETURN NULL; END IF;
  PERFORM set_config('luminix.clinic_id', v_link.clinic_id::text, true);
  SELECT jsonb_build_object(
      'clinicId', a.clinic_id,
      'canCancel', a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
        AND (a.deposit_status IS NOT DISTINCT FROM 'awaiting' OR coalesce(b.allow_client_cancellation, true)),
      'late', a.deposit_status IS DISTINCT FROM 'awaiting' AND now() > a.starts_at - make_interval(
        mins => coalesce(luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)),
      'canReschedule', a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
        AND now() <= a.starts_at - make_interval(mins => coalesce(b.rescheduling_notice_minutes,
          luminix.client_change_deadline_minutes(a.clinic_id, a.service_id), 0)),
      'via', CASE WHEN op.amount_cents IS NOT NULL THEN 'app'
                  WHEN a.deposit_status = 'confirmed' AND a.online_payment_status IS NULL
                    AND a.deposit_cents > 0 THEN 'pix' END,
      'paidCents', coalesce(op.amount_cents,
        CASE WHEN a.deposit_status = 'confirmed' AND a.online_payment_status IS NULL
          THEN a.deposit_cents END, 0),
      'lateKeptCents', coalesce(
        least(op.deposit_cap_cents,
          round(op.amount_cents * op.late_retention_percent / 100.0)::integer),
        CASE WHEN a.deposit_status = 'confirmed' AND a.online_payment_status IS NULL THEN
          round(a.deposit_cents * coalesce(s.late_change_retention_percent,
            b.late_change_retention_percent, 0) / 100.0)::integer END, 0))
    INTO v_result
    FROM luminix.appointments a
    LEFT JOIN luminix.booking_policies b ON b.clinic_id = a.clinic_id
    LEFT JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
    LEFT JOIN LATERAL (
      SELECT o.amount_cents, o.deposit_cap_cents, o.late_retention_percent
        FROM luminix.online_payments o
       WHERE o.clinic_id = a.clinic_id AND o.appointment_id = a.id
         AND o.status = 'paid' AND o.kind <> 'package' AND o.refund_status IS NULL
       ORDER BY o.created_at DESC LIMIT 1) op ON true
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
  UPDATE luminix.clinic_clients
     SET client_profile_id = v_profile.id, client_removed_at = NULL,
         contact_email = coalesce(contact_email, v_profile.contact_email), updated_at = now()
   WHERE clinic_id = v_link.clinic_id AND id = v_client.id;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN jsonb_build_object('slug', v_slug, 'appointmentId', v_link.appointment_id);
END $$;

-- Links already closed this way work again.
UPDATE luminix.appointment_links l SET expires_at = a.ends_at
  FROM luminix.appointments a
 WHERE a.clinic_id = l.clinic_id AND a.id = l.appointment_id AND l.answer = 'not_me';
