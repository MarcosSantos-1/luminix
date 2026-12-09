-- Parabéns automático: o espaço liga WhatsApp e/ou e-mail e as aniversariantes que autorizaram
-- mensagens recebem a felicitação no dia, uma vez por ano e por canal.
CREATE TABLE luminix.birthday_settings (
  clinic_id uuid PRIMARY KEY REFERENCES luminix.clinics(id),
  whatsapp boolean NOT NULL DEFAULT false,
  email boolean NOT NULL DEFAULT false,
  gift text NOT NULL DEFAULT '' CHECK (length(gift) <= 120),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE luminix.birthday_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.birthday_settings FORCE ROW LEVEL SECURITY;
-- The daily job lists the spaces that turned it on: `birthday_due` raises this flag for that read.
CREATE POLICY clinic_scope ON luminix.birthday_settings
  USING (clinic_id = luminix.current_clinic_id()
    OR current_setting('luminix.birthday_worker', true) = 'on')
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.birthday_settings FROM PUBLIC;

-- Which greeting already left, per client, year and channel. Only the functions below touch it.
CREATE TABLE luminix.birthday_greetings (
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  client_id uuid NOT NULL,
  year integer NOT NULL,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, client_id, year, channel)
);
ALTER TABLE luminix.birthday_greetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.birthday_greetings FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.birthday_greetings
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.birthday_greetings FROM PUBLIC;

CREATE FUNCTION luminix.read_birthday_settings(p_clinic uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  RETURN coalesce(
    (SELECT jsonb_build_object('whatsapp', s.whatsapp, 'email', s.email, 'gift', s.gift)
       FROM luminix.birthday_settings s WHERE s.clinic_id = p_clinic),
    jsonb_build_object('whatsapp', false, 'email', false, 'gift', ''));
END $$;

CREATE FUNCTION luminix.save_birthday_settings(
  p_clinic uuid, p_whatsapp boolean, p_email boolean, p_gift text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  IF length(coalesce(p_gift, '')) > 120 THEN
    RAISE EXCEPTION 'Invalid gift' USING ERRCODE = '22023';
  END IF;
  INSERT INTO luminix.birthday_settings (clinic_id, whatsapp, email, gift)
    VALUES (p_clinic, coalesce(p_whatsapp, false), coalesce(p_email, false), btrim(coalesce(p_gift, '')))
  ON CONFLICT (clinic_id) DO UPDATE SET whatsapp = EXCLUDED.whatsapp, email = EXCLUDED.email,
    gift = EXCLUDED.gift, updated_at = now();
END $$;

-- Today's birthdays (Brasília, after 8h) of spaces that turned a channel on, for clients who
-- accepted messages and have not received this year's greeting yet. One space at a time, each
-- under its own tenant context.
CREATE FUNCTION luminix.birthday_due()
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
             AND (c.marketing_opt_in OR c.whatsapp_opt_in_at IS NOT NULL)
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

-- True only for the call that registers it: whoever gets true sends.
CREATE FUNCTION luminix.claim_birthday_greeting(p_clinic uuid, p_client uuid, p_channel text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true); v_done integer;
BEGIN
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  INSERT INTO luminix.birthday_greetings (clinic_id, client_id, year, channel)
    VALUES (p_clinic, p_client, extract(year FROM luminix.clinic_today())::int, p_channel)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_done = ROW_COUNT;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_done = 1;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'read_birthday_settings(uuid)', 'save_birthday_settings(uuid, boolean, boolean, text)',
    'birthday_due()', 'claim_birthday_greeting(uuid, uuid, text)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION luminix.' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION luminix.' || f || ' TO luminix_api';
  END LOOP;
END $$;
