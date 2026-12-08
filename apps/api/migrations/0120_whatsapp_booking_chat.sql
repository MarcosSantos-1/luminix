-- Agendamento pela conversa do WhatsApp (ADR-052 §6).
-- 1. O passo da conversa (espaço, serviço, dia) fica guardado por 30 minutos sem resposta, na
--    chave opaca da conversa (hash do canal e do número, como as pausas da 0117).
-- 2. Só agenda quem tem ficha ativa no espaço com o mesmo celular de onde escreve. O número chega
--    verificado pelo provedor; a API nunca escolhe a ficha por outro dado.
-- 3. A reserva segue a do site (0056): mesmo bloqueio por agenda e checagem de conflito, origem
--    'client', pagamento no local. Serviço com sinal fica aguardando o Pix do espaço, como no
--    site (0118), e o link de pagamento (0119) cobra.

CREATE TABLE luminix.whatsapp_chats (
  chat_key text PRIMARY KEY CHECK (chat_key ~ '^[0-9a-f]{64}$'),
  clinic_id uuid REFERENCES luminix.clinics(id),
  step text NOT NULL CHECK (step IN ('space', 'service', 'day', 'time', 'confirm')),
  data jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(data) <= 4096),
  expires_at timestamptz NOT NULL
);
CREATE INDEX whatsapp_chats_expiry ON luminix.whatsapp_chats (expires_at);
REVOKE ALL ON luminix.whatsapp_chats FROM PUBLIC, luminix_api;
ALTER TABLE luminix.whatsapp_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.whatsapp_chats FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.whatsapp_chats
  USING (clinic_id = luminix.current_clinic_id()) WITH CHECK (clinic_id = luminix.current_clinic_id());

CREATE FUNCTION luminix.read_whatsapp_chat(p_key text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('clinicId', clinic_id, 'step', step, 'data', data)
    FROM luminix.whatsapp_chats WHERE chat_key = p_key AND expires_at > now()
$$;

CREATE FUNCTION luminix.save_whatsapp_chat(p_key text, p_clinic uuid, p_step text, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  DELETE FROM luminix.whatsapp_chats WHERE expires_at < now() - interval '1 day';
  INSERT INTO luminix.whatsapp_chats (chat_key, clinic_id, step, data, expires_at)
    VALUES (p_key, p_clinic, p_step, coalesce(p_data, '{}'), now() + interval '30 minutes')
  ON CONFLICT (chat_key) DO UPDATE
    SET clinic_id = EXCLUDED.clinic_id, step = EXCLUDED.step, data = EXCLUDED.data,
        expires_at = EXCLUDED.expires_at;
END $$;

CREATE FUNCTION luminix.clear_whatsapp_chat(p_key text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  DELETE FROM luminix.whatsapp_chats WHERE chat_key = p_key
$$;

-- The record of this phone in one space, with what the conversation needs. Booking needs the
-- published page (its catalog and free times are the public ones).
CREATE FUNCTION luminix.whatsapp_client_record(p_clinic uuid, p_phone text)
RETURNS TABLE (client_id uuid, first_name text, clinic_name text, slug text, paused boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT cc.id, split_part(btrim(cc.display_name), ' ', 1), c.name,
         CASE WHEN p.public_enabled THEN c.slug END,
         luminix.clinic_access_state(c.id)->>'state' = 'read_only'
    FROM luminix.clinic_clients cc
    JOIN luminix.clinics c ON c.id = cc.clinic_id AND c.status = 'active'
    LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.id
   WHERE cc.clinic_id = p_clinic AND cc.contact_phone = p_phone AND cc.status = 'active'
   ORDER BY cc.created_at DESC LIMIT 1
$$;

-- On the shared number: the spaces among `p_clinics` where this phone has a record with WhatsApp
-- consent. The phone alone never reveals any other space.
CREATE FUNCTION luminix.whatsapp_spaces_for_phone(p_phone text, p_clinics uuid[])
RETURNS TABLE (clinic_id uuid, name text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT DISTINCT c.id, c.name
    FROM luminix.clinic_clients cc
    JOIN luminix.clinics c ON c.id = cc.clinic_id AND c.status = 'active'
   WHERE cc.contact_phone = p_phone AND cc.status = 'active'
     AND cc.whatsapp_opt_in_at IS NOT NULL AND cc.clinic_id = ANY(p_clinics)
   ORDER BY c.name
$$;

CREATE FUNCTION luminix.whatsapp_book_appointment(
  p_clinic uuid, p_client uuid, p_phone text, p_service uuid, p_professional uuid,
  p_starts_at timestamptz, p_ends_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_mode text; v_price integer; v_id uuid; v_status text; v_deposit integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM luminix.clinic_clients
     WHERE clinic_id = p_clinic AND id = p_client AND contact_phone = p_phone AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  IF luminix.clinic_access_state(p_clinic)->>'state' = 'read_only' THEN
    RAISE EXCEPTION 'Booking paused' USING ERRCODE = '55000';
  END IF;
  IF p_starts_at IS NULL OR p_ends_at <= p_starts_at OR p_starts_at <= now() THEN
    RAISE EXCEPTION 'Invalid appointment time' USING ERRCODE = '22023';
  END IF;
  SELECT booking_mode, price_cents INTO v_mode, v_price FROM luminix.services
   WHERE clinic_id = p_clinic AND id = p_service AND status = 'active';
  IF v_mode IS NULL THEN RAISE EXCEPTION 'Service unavailable' USING ERRCODE = '22023'; END IF;
  IF p_professional IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM luminix.professionals
     WHERE clinic_id = p_clinic AND id = p_professional AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Professional unavailable' USING ERRCODE = '22023';
  END IF;
  IF luminix.service_requires_deposit(p_clinic, p_service) THEN
    IF NOT EXISTS (SELECT 1 FROM luminix.booking_policies
                    WHERE clinic_id = p_clinic AND pix_key IS NOT NULL) THEN
      RAISE EXCEPTION 'Deposit required' USING ERRCODE = '55000';
    END IF;
    v_deposit := luminix.deposit_share(p_clinic, p_service, v_price);
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_clinic::text || coalesce(p_professional::text, ''), 0));
  IF EXISTS (
    SELECT 1 FROM luminix.appointments
     WHERE clinic_id = p_clinic AND status IN ('scheduled', 'confirmed')
       AND starts_at < p_ends_at AND ends_at > p_starts_at
       AND (p_professional IS NULL OR professional_id = p_professional)
  ) THEN
    RAISE EXCEPTION 'Slot taken' USING ERRCODE = '23P01';
  END IF;
  v_status := CASE WHEN v_mode = 'instant' AND coalesce(v_deposit, 0) <= 0
                   THEN 'confirmed' ELSE 'scheduled' END;
  INSERT INTO luminix.appointments
    (clinic_id, clinic_client_id, service_id, professional_id, starts_at, ends_at, status,
     booking_source, client_payment_method, deposit_cents, deposit_status, deposit_due_at)
  VALUES (p_clinic, p_client, p_service, p_professional, p_starts_at, p_ends_at, v_status,
    'client', 'local',
    CASE WHEN v_deposit > 0 THEN v_deposit END,
    CASE WHEN v_deposit > 0 THEN 'awaiting' END,
    CASE WHEN v_deposit > 0 THEN p_starts_at END)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'status', v_status,
    'depositCents', CASE WHEN v_deposit > 0 THEN v_deposit END);
END $$;

REVOKE ALL ON FUNCTION luminix.read_whatsapp_chat(text), luminix.save_whatsapp_chat(text, uuid, text, jsonb),
  luminix.clear_whatsapp_chat(text), luminix.whatsapp_client_record(uuid, text),
  luminix.whatsapp_spaces_for_phone(text, uuid[]),
  luminix.whatsapp_book_appointment(uuid, uuid, text, uuid, uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.read_whatsapp_chat(text), luminix.save_whatsapp_chat(text, uuid, text, jsonb),
  luminix.clear_whatsapp_chat(text), luminix.whatsapp_client_record(uuid, text),
  luminix.whatsapp_spaces_for_phone(text, uuid[]),
  luminix.whatsapp_book_appointment(uuid, uuid, text, uuid, uuid, timestamptz, timestamptz) TO luminix_api;
