-- Mensagens separadas de aniversário/saudade e do voucher, com um recado do espaço. São mensagens de
-- Marketing: só vão a quem autorizou novidades (marketing_opt_in), não apenas lembretes.

ALTER TABLE luminix.birthday_settings
  ADD COLUMN voucher_note text NOT NULL DEFAULT '' CHECK (length(voucher_note) <= 200);
ALTER TABLE luminix.winback_settings
  ADD COLUMN voucher_note text NOT NULL DEFAULT '' CHECK (length(voucher_note) <= 200);
ALTER TABLE luminix.client_vouchers
  ADD COLUMN note text NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  ADD COLUMN send_whatsapp boolean NOT NULL DEFAULT false;

CREATE FUNCTION luminix.save_voucher_note(p_clinic uuid, p_reason text, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  IF p_reason = 'birthday' THEN
    UPDATE luminix.birthday_settings SET voucher_note = btrim(coalesce(p_note, ''))
     WHERE clinic_id = p_clinic;
  ELSE
    UPDATE luminix.winback_settings SET voucher_note = btrim(coalesce(p_note, ''))
     WHERE clinic_id = p_clinic;
  END IF;
END $$;

-- The note and the WhatsApp request of a voucher issued by hand.
CREATE FUNCTION luminix.set_voucher_message(p_clinic uuid, p_voucher uuid, p_note text, p_send boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid voucher' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  UPDATE luminix.client_vouchers SET note = btrim(coalesce(p_note, '')),
    send_whatsapp = coalesce(p_send, false)
   WHERE clinic_id = p_clinic AND id = p_voucher;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
END $$;

-- Vouchers waiting for their own WhatsApp message (8h–20h, issued in the last 3 days). The
-- dispatch key sends each one once.
CREATE FUNCTION luminix.voucher_messages_due(p_clinic uuid)
RETURNS TABLE (
  voucher_id uuid, client_name text, phone text, clinic_name text, discount_type text,
  discount_value integer, service_name text, expires_on date, note text
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  IF extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo') NOT BETWEEN 8 AND 19 THEN RETURN; END IF;
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  RETURN QUERY
    SELECT v.id, c.display_name::text, c.contact_phone::text, cl.name::text, v.discount_type,
           v.discount_value, s.name::text, v.expires_on, v.note
      FROM luminix.client_vouchers v
      JOIN luminix.clinics cl ON cl.id = v.clinic_id AND cl.status = 'active'
      JOIN luminix.clinic_clients c ON c.clinic_id = v.clinic_id AND c.id = v.clinic_client_id
      LEFT JOIN luminix.services s ON s.clinic_id = v.clinic_id AND s.id = v.service_id
     WHERE v.clinic_id = p_clinic AND v.send_whatsapp AND v.appointment_id IS NULL
       AND v.created_at > now() - interval '3 days' AND v.expires_on >= luminix.clinic_today()
       AND c.status = 'active' AND c.marketing_opt_in AND c.contact_phone IS NOT NULL
     ORDER BY v.created_at
     LIMIT 10;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;

CREATE OR REPLACE FUNCTION luminix.birthday_due()
RETURNS TABLE (
  clinic_id uuid, client_id uuid, client_name text, phone text, email text,
  send_whatsapp boolean, send_email boolean, gift text, clinic_name text, slug text,
  public_enabled boolean, share_code text, reply_to text, whatsapp_contact text, public_contacts boolean
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true); v_clinic uuid; v_ids uuid[];
BEGIN
  IF extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo') < 8 THEN RETURN; END IF;
  PERFORM set_config('luminix.birthday_worker', 'on', true);
  SELECT coalesce(array_agg(s.clinic_id), '{}') INTO v_ids
    FROM luminix.birthday_settings s WHERE s.whatsapp OR s.email;
  PERFORM set_config('luminix.birthday_worker', 'off', true);
  FOREACH v_clinic IN ARRAY v_ids LOOP
    PERFORM set_config('luminix.clinic_id', v_clinic::text, true);
    RETURN QUERY
    SELECT s.clinic_id, c.id, c.display_name, c.contact_phone, c.contact_email,
           s.whatsapp AND c.contact_phone IS NOT NULL
             AND c.marketing_opt_in
             AND NOT EXISTS (SELECT 1 FROM luminix.birthday_greetings g WHERE g.clinic_id = c.clinic_id
               AND g.client_id = c.id AND g.year = extract(year FROM luminix.clinic_today())::int
               AND g.channel = 'whatsapp'),
           s.email AND c.contact_email IS NOT NULL AND c.marketing_opt_in
             AND NOT EXISTS (SELECT 1 FROM luminix.birthday_greetings g WHERE g.clinic_id = c.clinic_id
               AND g.client_id = c.id AND g.year = extract(year FROM luminix.clinic_today())::int
               AND g.channel = 'email'),
           s.gift, cl.name, cl.slug, coalesce(p.public_enabled, false), cl.share_code,
           p.contact_email, p.whatsapp_phone, coalesce(p.public_contacts, false)
      FROM luminix.birthday_settings s
      JOIN luminix.clinics cl ON cl.id = s.clinic_id AND cl.status = 'active'
      LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = s.clinic_id
      JOIN luminix.clinic_clients c ON c.clinic_id = s.clinic_id AND c.status = 'active'
     WHERE s.clinic_id = v_clinic AND c.birth_date IS NOT NULL
       AND to_char(c.birth_date, 'MM-DD') = to_char(luminix.clinic_today(), 'MM-DD');
  END LOOP;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;
CREATE OR REPLACE FUNCTION luminix.winback_due()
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
               AND c.marketing_opt_in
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
CREATE OR REPLACE FUNCTION luminix.automatic_voucher(p_clinic uuid, p_client uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true);
  v_type text; v_value integer; v_service uuid; v_days integer; v_member uuid;
  v_id uuid; v_today date; v_result jsonb; v_note text; v_send boolean;
BEGIN
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_clinic::text || p_client::text || p_reason, 0));
  v_today := luminix.clinic_today();
  IF p_reason = 'birthday' THEN
    SELECT voucher_type, voucher_value, voucher_service_id, voucher_days, configured_by_membership_id,
        voucher_note, whatsapp
      INTO v_type, v_value, v_service, v_days, v_member, v_note, v_send
      FROM luminix.birthday_settings WHERE clinic_id = p_clinic AND (whatsapp OR email);
  ELSIF p_reason = 'winback' THEN
    SELECT voucher_type, voucher_value, voucher_service_id, voucher_days, configured_by_membership_id,
        voucher_note, whatsapp
      INTO v_type, v_value, v_service, v_days, v_member, v_note, v_send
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
          created_by_membership_id, discount_type, discount_value, expires_on, service_id, note, send_whatsapp)
        VALUES (v_id, p_clinic, p_client, v_member, v_type, v_value, v_today + v_days, v_service,
          v_note, v_send);
      INSERT INTO luminix.automatic_vouchers (voucher_id, clinic_id, client_id, reason)
        VALUES (v_id, p_clinic, p_client, p_reason);
    END IF;
    SELECT jsonb_build_object('type', v.discount_type, 'value', v.discount_value,
        'expiresOn', v.expires_on, 'serviceName', s.name, 'note', v.note)
      INTO v_result
      FROM luminix.client_vouchers v
      LEFT JOIN luminix.services s ON s.clinic_id = v.clinic_id AND s.id = v.service_id
     WHERE v.clinic_id = p_clinic AND v.id = v_id AND v.appointment_id IS NULL
       AND v.expires_on >= v_today;
  END IF;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_result;
END $$;
CREATE OR REPLACE FUNCTION luminix.read_relationship(p_clinic uuid)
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
            'days', s.voucher_days, 'note', s.voucher_note) END)
         FROM luminix.birthday_settings s WHERE s.clinic_id = p_clinic),
      jsonb_build_object('whatsapp', false, 'email', false, 'gift', '', 'voucher', NULL)),
    'winback', coalesce(
      (SELECT jsonb_build_object('whatsapp', s.whatsapp, 'email', s.email, 'days', s.inactive_days,
          'voucher', CASE WHEN s.voucher_type IS NULL THEN NULL ELSE jsonb_build_object(
            'type', s.voucher_type, 'value', s.voucher_value, 'serviceId', s.voucher_service_id,
            'days', s.voucher_days, 'note', s.voucher_note) END)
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

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'save_voucher_note(uuid, text, text)', 'set_voucher_message(uuid, uuid, text, boolean)',
    'voucher_messages_due(uuid)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION luminix.' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION luminix.' || f || ' TO luminix_api';
  END LOOP;
END $$;
