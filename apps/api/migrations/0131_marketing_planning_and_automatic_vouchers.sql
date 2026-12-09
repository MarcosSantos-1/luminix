-- Marketing: postagem planejada com várias fotos/vídeos/artes e observações; voucher automático
-- no aniversário e para quem sumiu; registro do que já foi enviado a cada cliente.

ALTER TABLE luminix.marketing_posts
  ADD COLUMN notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]'
    CHECK (jsonb_typeof(attachments) = 'array' AND jsonb_array_length(attachments) <= 10);

-- ---------- Vídeos prontos (bucket privado) ----------
CREATE TABLE luminix.marketing_videos (
  id uuid PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  status text NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'ready')),
  mime text NOT NULL CHECK (mime IN ('video/mp4', 'video/quicktime', 'video/webm')),
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 100000000),
  created_by_membership_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id),
  FOREIGN KEY (clinic_id, created_by_membership_id) REFERENCES luminix.clinic_memberships(clinic_id, id)
);
ALTER TABLE luminix.marketing_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.marketing_videos FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.marketing_videos
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.marketing_videos
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();
REVOKE ALL ON luminix.marketing_videos FROM PUBLIC;
GRANT SELECT ON luminix.marketing_videos TO luminix_api;

CREATE FUNCTION luminix.start_marketing_video(p_clinic uuid, p_id uuid, p_mime text, p_bytes integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  v_member := luminix.marketing_member(p_clinic);
  IF (SELECT count(*) FROM luminix.marketing_videos
       WHERE clinic_id = p_clinic AND created_at > now() - interval '1 day') >= 30 THEN
    RAISE EXCEPTION 'Video limit' USING ERRCODE = '55000';
  END IF;
  INSERT INTO luminix.marketing_videos (id, clinic_id, mime, bytes, created_by_membership_id)
    VALUES (p_id, p_clinic, p_mime, p_bytes, v_member);
END $$;

CREATE FUNCTION luminix.finish_marketing_video(p_clinic uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  UPDATE luminix.marketing_videos SET status = 'ready' WHERE clinic_id = p_clinic AND id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
END $$;

-- Only a video no post uses anymore; true when the caller must delete the file.
CREATE FUNCTION luminix.drop_marketing_video(p_clinic uuid, p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  DELETE FROM luminix.marketing_videos v WHERE v.clinic_id = p_clinic AND v.id = p_id
    AND NOT EXISTS (SELECT 1 FROM luminix.marketing_posts p WHERE p.clinic_id = p_clinic
      AND p.attachments @> jsonb_build_array(jsonb_build_object('kind', 'video', 'id', p_id::text)));
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION luminix.save_marketing_post(p_clinic uuid, p_post uuid, p_data jsonb, p_delete boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_id uuid; v_media uuid; v_files jsonb; v_notes text; v_item jsonb;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_post IS NULL THEN
    RAISE EXCEPTION 'Invalid post' USING ERRCODE = '22023';
  END IF;
  SELECT a.membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'marketing:manage') a;
  IF p_delete THEN
    DELETE FROM luminix.marketing_posts WHERE clinic_id = p_clinic AND id = p_post;
    RETURN p_post;
  END IF;
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object'
    OR jsonb_typeof(coalesce(p_data->'channels', '[]'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'Invalid post' USING ERRCODE = '22023';
  END IF;
  v_media := nullif(p_data->>'mediaItemId', '')::uuid;
  IF v_media IS NOT NULL THEN
    PERFORM 1 FROM luminix.media_items WHERE clinic_id = p_clinic AND id = v_media AND status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid media' USING ERRCODE = '22023'; END IF;
  END IF;
  -- Absent keys keep what is saved ("Publiquei" does not send them).
  SELECT coalesce(p_data->'attachments', p.attachments), coalesce(p_data->>'notes', p.notes)
    INTO v_files, v_notes
    FROM (SELECT 1) one
    LEFT JOIN luminix.marketing_posts p ON p.clinic_id = p_clinic AND p.id = p_post;
  v_files := coalesce(v_files, '[]'::jsonb);
  IF jsonb_typeof(v_files) <> 'array' OR jsonb_array_length(v_files) > 10 THEN
    RAISE EXCEPTION 'Invalid media' USING ERRCODE = '22023';
  END IF;
  IF p_data ? 'attachments' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_files) LOOP
      IF v_item->>'kind' = 'photo' THEN
        PERFORM 1 FROM luminix.media_items WHERE clinic_id = p_clinic
          AND id = (v_item->>'id')::uuid AND status = 'active';
      ELSIF v_item->>'kind' = 'art' THEN
        PERFORM 1 FROM luminix.marketing_generations WHERE clinic_id = p_clinic
          AND id = (v_item->>'id')::uuid AND hidden_at IS NULL AND final_key IS NOT NULL;
      ELSIF v_item->>'kind' = 'video' THEN
        PERFORM 1 FROM luminix.marketing_videos WHERE clinic_id = p_clinic
          AND id = (v_item->>'id')::uuid AND status = 'ready';
      ELSE
        RAISE EXCEPTION 'Invalid media' USING ERRCODE = '22023';
      END IF;
      IF NOT FOUND THEN RAISE EXCEPTION 'Invalid media' USING ERRCODE = '22023'; END IF;
    END LOOP;
  END IF;
  INSERT INTO luminix.marketing_posts (id, clinic_id, title, caption, scheduled_on, scheduled_time,
      channels, format, status, media_item_id, notes, attachments, created_by_membership_id)
    VALUES (p_post, p_clinic, btrim(p_data->>'title'), coalesce(p_data->>'caption', ''),
      nullif(p_data->>'scheduledOn', '')::date, nullif(p_data->>'scheduledTime', ''),
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_data->'channels', '[]'::jsonb))),
      coalesce(p_data->>'format', 'post'), coalesce(p_data->>'status', 'planned'), v_media,
      coalesce(v_notes, ''), v_files, v_member)
  ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, caption = EXCLUDED.caption,
      scheduled_on = EXCLUDED.scheduled_on, scheduled_time = EXCLUDED.scheduled_time,
      channels = EXCLUDED.channels, format = EXCLUDED.format, status = EXCLUDED.status,
      media_item_id = EXCLUDED.media_item_id, notes = EXCLUDED.notes,
      attachments = EXCLUDED.attachments, updated_at = now()
    WHERE luminix.marketing_posts.clinic_id = p_clinic
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Invalid post' USING ERRCODE = '22023'; END IF;
  RETURN v_id;
END $$;

-- ---------- Voucher automático ----------
ALTER TABLE luminix.birthday_settings
  ADD COLUMN voucher_type text CHECK (voucher_type IN ('percent', 'fixed', 'service')),
  ADD COLUMN voucher_value integer CHECK (voucher_value BETWEEN 1 AND 100000000),
  ADD COLUMN voucher_service_id uuid,
  ADD COLUMN voucher_days integer NOT NULL DEFAULT 30 CHECK (voucher_days BETWEEN 1 AND 365),
  ADD COLUMN configured_by_membership_id uuid;

CREATE TABLE luminix.winback_settings (
  clinic_id uuid PRIMARY KEY REFERENCES luminix.clinics(id),
  whatsapp boolean NOT NULL DEFAULT false,
  email boolean NOT NULL DEFAULT false,
  inactive_days integer NOT NULL DEFAULT 60 CHECK (inactive_days BETWEEN 30 AND 365),
  voucher_type text CHECK (voucher_type IN ('percent', 'fixed', 'service')),
  voucher_value integer CHECK (voucher_value BETWEEN 1 AND 100000000),
  voucher_service_id uuid,
  voucher_days integer NOT NULL DEFAULT 30 CHECK (voucher_days BETWEEN 1 AND 365),
  configured_by_membership_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE luminix.winback_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.winback_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.winback_settings
  USING (clinic_id = luminix.current_clinic_id()
    OR current_setting('luminix.birthday_worker', true) = 'on')
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.winback_settings FROM PUBLIC;

CREATE TABLE luminix.winback_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  client_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX winback_messages_client ON luminix.winback_messages (clinic_id, client_id, sent_at);
ALTER TABLE luminix.winback_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.winback_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.winback_messages
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.winback_messages FROM PUBLIC;

CREATE TABLE luminix.automatic_vouchers (
  voucher_id uuid PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  client_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('birthday', 'winback')),
  issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX automatic_vouchers_client ON luminix.automatic_vouchers (clinic_id, client_id, reason);
ALTER TABLE luminix.automatic_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.automatic_vouchers FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.automatic_vouchers
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.automatic_vouchers FROM PUBLIC;

-- Settings of both automations plus what was already sent, for the Marketing page.
CREATE FUNCTION luminix.read_relationship(p_clinic uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object(
    'birthday', coalesce(
      (SELECT jsonb_build_object('whatsapp', s.whatsapp, 'email', s.email, 'gift', s.gift,
          'voucher', CASE WHEN s.voucher_type IS NULL THEN NULL ELSE jsonb_build_object(
            'type', s.voucher_type, 'value', s.voucher_value, 'serviceId', s.voucher_service_id,
            'days', s.voucher_days) END)
         FROM luminix.birthday_settings s WHERE s.clinic_id = p_clinic),
      jsonb_build_object('whatsapp', false, 'email', false, 'gift', '', 'voucher', NULL)),
    'winback', coalesce(
      (SELECT jsonb_build_object('whatsapp', s.whatsapp, 'email', s.email, 'days', s.inactive_days,
          'voucher', CASE WHEN s.voucher_type IS NULL THEN NULL ELSE jsonb_build_object(
            'type', s.voucher_type, 'value', s.voucher_value, 'serviceId', s.voucher_service_id,
            'days', s.voucher_days) END)
         FROM luminix.winback_settings s WHERE s.clinic_id = p_clinic),
      jsonb_build_object('whatsapp', false, 'email', false, 'days', 60, 'voucher', NULL)),
    'sent', coalesce((
      SELECT jsonb_agg(jsonb_build_object('clientId', x.client_id, 'reason', x.reason,
          'channel', x.channel, 'sentAt', x.sent_at))
        FROM (
          SELECT g.client_id, 'birthday' AS reason, g.channel, g.sent_at
            FROM luminix.birthday_greetings g
           WHERE g.clinic_id = p_clinic AND g.year = extract(year FROM luminix.clinic_today())::int
          UNION ALL
          SELECT m.client_id, 'winback', m.channel, max(m.sent_at)
            FROM luminix.winback_messages m
           WHERE m.clinic_id = p_clinic AND m.sent_at > now() - interval '90 days'
           GROUP BY m.client_id, m.channel
        ) x), '[]'::jsonb),
    'vouchers', coalesce((
      SELECT jsonb_agg(jsonb_build_object('clientId', a.client_id, 'reason', a.reason,
          'expiresOn', v.expires_on, 'used', v.appointment_id IS NOT NULL))
        FROM luminix.automatic_vouchers a
        JOIN luminix.client_vouchers v ON v.clinic_id = a.clinic_id AND v.id = a.voucher_id
       WHERE a.clinic_id = p_clinic AND v.expires_on >= luminix.clinic_today()), '[]'::jsonb));
END $$;

-- p_reason 'birthday' or 'winback'; p_data {whatsapp,email,gift?,days?,voucher:{type,value,serviceId,days}|null}.
CREATE FUNCTION luminix.save_relationship_settings(p_clinic uuid, p_reason text, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_voucher jsonb; v_type text; v_value integer; v_service uuid; v_days integer;
BEGIN
  v_member := luminix.marketing_member(p_clinic);
  v_voucher := CASE WHEN jsonb_typeof(p_data->'voucher') = 'object' THEN p_data->'voucher' END;
  IF v_voucher IS NOT NULL THEN
    -- Giving a discount is a money decision, like issuing a voucher by hand.
    PERFORM 1 FROM luminix.authorize_staff_clinic(
      nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
    v_type := v_voucher->>'type';
    v_value := CASE WHEN v_type = 'service' THEN 100 ELSE (v_voucher->>'value')::integer END;
    v_service := CASE WHEN v_type = 'service' THEN (v_voucher->>'serviceId')::uuid END;
    v_days := coalesce((v_voucher->>'days')::integer, 30);
    IF v_type NOT IN ('percent', 'fixed', 'service') OR v_value IS NULL OR v_value < 1
      OR (v_type = 'percent' AND v_value > 100)
      OR (v_type = 'service' AND NOT EXISTS (SELECT 1 FROM luminix.services
            WHERE clinic_id = p_clinic AND id = v_service AND status = 'active')) THEN
      RAISE EXCEPTION 'Invalid voucher' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p_reason = 'birthday' THEN
    INSERT INTO luminix.birthday_settings (clinic_id, whatsapp, email, gift, voucher_type,
        voucher_value, voucher_service_id, voucher_days, configured_by_membership_id)
      VALUES (p_clinic, coalesce((p_data->>'whatsapp')::boolean, false),
        coalesce((p_data->>'email')::boolean, false), btrim(coalesce(p_data->>'gift', '')),
        v_type, v_value, v_service, coalesce(v_days, 30), v_member)
    ON CONFLICT (clinic_id) DO UPDATE SET whatsapp = EXCLUDED.whatsapp, email = EXCLUDED.email,
      gift = EXCLUDED.gift, voucher_type = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_type ELSE luminix.birthday_settings.voucher_type END,
      voucher_value = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_value ELSE luminix.birthday_settings.voucher_value END,
      voucher_service_id = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_service_id ELSE luminix.birthday_settings.voucher_service_id END,
      voucher_days = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_days ELSE luminix.birthday_settings.voucher_days END,
      configured_by_membership_id = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.configured_by_membership_id ELSE luminix.birthday_settings.configured_by_membership_id END, updated_at = now();
  ELSIF p_reason = 'winback' THEN
    INSERT INTO luminix.winback_settings (clinic_id, whatsapp, email, inactive_days, voucher_type,
        voucher_value, voucher_service_id, voucher_days, configured_by_membership_id)
      VALUES (p_clinic, coalesce((p_data->>'whatsapp')::boolean, false),
        coalesce((p_data->>'email')::boolean, false), coalesce((p_data->>'days')::integer, 60),
        v_type, v_value, v_service, coalesce(v_days, 30), v_member)
    ON CONFLICT (clinic_id) DO UPDATE SET whatsapp = EXCLUDED.whatsapp, email = EXCLUDED.email,
      inactive_days = EXCLUDED.inactive_days, voucher_type = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_type ELSE luminix.winback_settings.voucher_type END,
      voucher_value = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_value ELSE luminix.winback_settings.voucher_value END,
      voucher_service_id = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_service_id ELSE luminix.winback_settings.voucher_service_id END,
      voucher_days = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.voucher_days ELSE luminix.winback_settings.voucher_days END,
      configured_by_membership_id = CASE WHEN p_data ? 'voucher' THEN EXCLUDED.configured_by_membership_id ELSE luminix.winback_settings.configured_by_membership_id END, updated_at = now();
  ELSE
    RAISE EXCEPTION 'Invalid automation' USING ERRCODE = '22023';
  END IF;
END $$;

-- The voucher of this birthday (one a year) or of this absence (one every 90 days), issued on the
-- first call and returned by the next ones. NULL when the space gives none.
CREATE FUNCTION luminix.automatic_voucher(p_clinic uuid, p_client uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true);
  v_type text; v_value integer; v_service uuid; v_days integer; v_member uuid;
  v_id uuid; v_today date; v_result jsonb;
BEGIN
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_clinic::text || p_client::text || p_reason, 0));
  v_today := luminix.clinic_today();
  IF p_reason = 'birthday' THEN
    SELECT voucher_type, voucher_value, voucher_service_id, voucher_days, configured_by_membership_id
      INTO v_type, v_value, v_service, v_days, v_member
      FROM luminix.birthday_settings WHERE clinic_id = p_clinic AND (whatsapp OR email);
  ELSIF p_reason = 'winback' THEN
    SELECT voucher_type, voucher_value, voucher_service_id, voucher_days, configured_by_membership_id
      INTO v_type, v_value, v_service, v_days, v_member
      FROM luminix.winback_settings WHERE clinic_id = p_clinic AND (whatsapp OR email);
  END IF;
  IF v_type IS NOT NULL AND v_member IS NOT NULL AND EXISTS (
    SELECT 1 FROM luminix.clinic_clients
     WHERE clinic_id = p_clinic AND id = p_client AND status = 'active') THEN
    SELECT voucher_id INTO v_id FROM luminix.automatic_vouchers
     WHERE clinic_id = p_clinic AND client_id = p_client AND reason = p_reason
       AND issued_at > now() - CASE WHEN p_reason = 'birthday' THEN interval '300 days'
         ELSE interval '90 days' END
     ORDER BY issued_at DESC LIMIT 1;
    IF v_id IS NULL AND (v_type <> 'service' OR EXISTS (SELECT 1 FROM luminix.services
        WHERE clinic_id = p_clinic AND id = v_service AND status = 'active')) THEN
      v_id := gen_random_uuid();
      INSERT INTO luminix.client_vouchers (id, clinic_id, clinic_client_id,
          created_by_membership_id, discount_type, discount_value, expires_on, service_id)
        VALUES (v_id, p_clinic, p_client, v_member, v_type, v_value, v_today + v_days, v_service);
      INSERT INTO luminix.automatic_vouchers (voucher_id, clinic_id, client_id, reason)
        VALUES (v_id, p_clinic, p_client, p_reason);
    END IF;
    SELECT jsonb_build_object('type', v.discount_type, 'value', v.discount_value,
        'expiresOn', v.expires_on, 'serviceName', s.name)
      INTO v_result
      FROM luminix.client_vouchers v
      LEFT JOIN luminix.services s ON s.clinic_id = v.clinic_id AND s.id = v.service_id
     WHERE v.clinic_id = p_clinic AND v.id = v_id AND v.appointment_id IS NULL
       AND v.expires_on >= v_today;
  END IF;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_result;
END $$;

-- Clients who stopped coming, of spaces that turned the message on, at most 15 a day per space so
-- the number is not flagged. After 8h (Brasília), never twice on a channel within 90 days.
CREATE FUNCTION luminix.winback_due()
RETURNS TABLE (
  clinic_id uuid, client_id uuid, client_name text, phone text, email text,
  send_whatsapp boolean, send_email boolean, clinic_name text, slug text,
  public_enabled boolean, share_code text, reply_to text, whatsapp_contact text, public_contacts boolean
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true); v_clinic uuid; v_ids uuid[];
BEGIN
  IF extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo') < 8 THEN RETURN; END IF;
  PERFORM set_config('luminix.birthday_worker', 'on', true);
  SELECT coalesce(array_agg(s.clinic_id), '{}') INTO v_ids
    FROM luminix.winback_settings s WHERE s.whatsapp OR s.email;
  PERFORM set_config('luminix.birthday_worker', 'off', true);
  FOREACH v_clinic IN ARRAY v_ids LOOP
    PERFORM set_config('luminix.clinic_id', v_clinic::text, true);
    RETURN QUERY
    SELECT x.* FROM (
      SELECT s.clinic_id, c.id, c.display_name, c.contact_phone, c.contact_email,
             s.whatsapp AND c.contact_phone IS NOT NULL
               AND (c.marketing_opt_in OR c.whatsapp_opt_in_at IS NOT NULL)
               AND NOT EXISTS (SELECT 1 FROM luminix.winback_messages m WHERE m.clinic_id = c.clinic_id
                 AND m.client_id = c.id AND m.channel = 'whatsapp'
                 AND m.sent_at > now() - interval '90 days') AS by_whatsapp,
             s.email AND c.contact_email IS NOT NULL AND c.marketing_opt_in
               AND NOT EXISTS (SELECT 1 FROM luminix.winback_messages m WHERE m.clinic_id = c.clinic_id
                 AND m.client_id = c.id AND m.channel = 'email'
                 AND m.sent_at > now() - interval '90 days') AS by_email,
             cl.name, cl.slug, coalesce(p.public_enabled, false), cl.share_code,
             p.contact_email AS reply, p.whatsapp_phone, coalesce(p.public_contacts, false)
        FROM luminix.winback_settings s
        JOIN luminix.clinics cl ON cl.id = s.clinic_id AND cl.status = 'active'
        LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = s.clinic_id
        JOIN luminix.clinic_clients c ON c.clinic_id = s.clinic_id AND c.status = 'active'
       WHERE s.clinic_id = v_clinic AND c.created_at < now() - interval '30 days'
         AND NOT EXISTS (SELECT 1 FROM luminix.appointments a WHERE a.clinic_id = c.clinic_id
           AND a.clinic_client_id = c.id AND a.status IN ('completed', 'confirmed', 'scheduled')
           AND a.starts_at > now() - make_interval(days => s.inactive_days))
    ) x
    WHERE x.by_whatsapp OR x.by_email
    LIMIT greatest(0, 15 - (SELECT count(DISTINCT m.client_id) FROM luminix.winback_messages m
      WHERE m.clinic_id = v_clinic AND m.sent_at > now() - interval '24 hours'));
  END LOOP;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;

-- Registers a message; false when one already left on this channel within 90 days.
CREATE FUNCTION luminix.claim_winback_message(p_clinic uuid, p_client uuid, p_channel text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true); v_done integer;
BEGIN
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_clinic::text || p_client::text || p_channel, 0));
  INSERT INTO luminix.winback_messages (clinic_id, client_id, channel)
    SELECT p_clinic, p_client, p_channel
     WHERE NOT EXISTS (SELECT 1 FROM luminix.winback_messages m WHERE m.clinic_id = p_clinic
       AND m.client_id = p_client AND m.channel = p_channel AND m.sent_at > now() - interval '90 days');
  GET DIAGNOSTICS v_done = ROW_COUNT;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_done = 1;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'start_marketing_video(uuid, uuid, text, integer)', 'finish_marketing_video(uuid, uuid)',
    'drop_marketing_video(uuid, uuid)', 'read_relationship(uuid)',
    'save_relationship_settings(uuid, text, jsonb)', 'automatic_voucher(uuid, uuid, text)',
    'winback_due()', 'claim_winback_message(uuid, uuid, text)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION luminix.' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION luminix.' || f || ' TO luminix_api';
  END LOOP;
END $$;
