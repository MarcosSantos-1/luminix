-- Link de pagamento do sinal (ADR-052 §6): quem tem o link vê o essencial do atendimento e paga
-- o sinal sem entrar na conta. O token (32 bytes aleatórios) só existe na mensagem enviada; o
-- banco guarda o SHA-256. Um link por atendimento: emitir de novo troca o token e o anterior
-- para de funcionar. O link fecha sozinho quando o atendimento começa, é cancelado ou o sinal
-- deixa de estar pendente.
--
-- Consentimento de WhatsApp na ficha: a equipe marca que a cliente autorizou receber avisos pelo
-- WhatsApp. Sem ele, nenhuma mensagem automática de boas-vindas sai.

ALTER TABLE luminix.clinic_clients ADD COLUMN whatsapp_opt_in_at timestamptz;

CREATE TABLE luminix.payment_links (
  clinic_id uuid NOT NULL,
  appointment_id uuid NOT NULL,
  token_hash bytea NOT NULL CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  PRIMARY KEY (clinic_id, appointment_id),
  FOREIGN KEY (clinic_id, appointment_id) REFERENCES luminix.appointments(clinic_id, id)
);
CREATE UNIQUE INDEX payment_links_token ON luminix.payment_links (token_hash);
-- Only through the functions below (same scope rules as appointment_links).
REVOKE ALL ON luminix.payment_links FROM PUBLIC, luminix_api;
ALTER TABLE luminix.payment_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.payment_links FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.payment_links
  USING (clinic_id = luminix.current_clinic_id()) WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.payment_links
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();

-- Whether a visit still owes a deposit that the link can collect.
CREATE FUNCTION luminix.payment_link_open(p_row luminix.appointments)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(p_row.status IN ('scheduled', 'confirmed') AND p_row.starts_at > now()
     AND (p_row.deposit_status IN ('awaiting', 'reported')
          OR p_row.online_payment_status = 'awaiting'), false)
$$;
REVOKE ALL ON FUNCTION luminix.payment_link_open(luminix.appointments) FROM PUBLIC;

-- Server side, right before the message goes out. False when nothing is owed.
CREATE FUNCTION luminix.issue_payment_link(p_clinic uuid, p_appointment uuid, p_hash bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row luminix.appointments%ROWTYPE;
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN
    RAISE EXCEPTION 'Invalid link' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment FOR UPDATE;
  IF NOT FOUND OR NOT luminix.payment_link_open(v_row) THEN RETURN false; END IF;
  INSERT INTO luminix.payment_links (clinic_id, appointment_id, token_hash)
    VALUES (p_clinic, p_appointment, p_hash)
  ON CONFLICT (clinic_id, appointment_id) DO UPDATE
    SET token_hash = EXCLUDED.token_hash, created_at = now(), opened_at = NULL;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION luminix.issue_payment_link(uuid, uuid, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.issue_payment_link(uuid, uuid, bytea) TO luminix_api;

-- Public view of the link. NULL when unknown. No client data besides the first name.
CREATE FUNCTION luminix.read_payment_link(p_hash bytea)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.payment_links%ROWTYPE; v_result jsonb;
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN RETURN NULL; END IF;
  SELECT * INTO v_link FROM luminix.payment_links WHERE token_hash = p_hash;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_link.opened_at IS NULL THEN
    UPDATE luminix.payment_links SET opened_at = now()
     WHERE clinic_id = v_link.clinic_id AND appointment_id = v_link.appointment_id;
  END IF;
  SELECT jsonb_build_object(
      'clinic', jsonb_build_object(
        'name', c.name,
        'slug', CASE WHEN p.public_enabled THEN c.slug END,
        'theme', st.theme,
        'logoKey', logo.large_object_key,
        'whatsapp', CASE WHEN p.public_contacts THEN p.whatsapp_phone END),
      'open', luminix.payment_link_open(a),
      'appointment', jsonb_build_object(
        'id', a.id,
        'firstName', split_part(btrim(cc.display_name), ' ', 1),
        'service', s.name,
        'professional', pr.display_name,
        'startsAt', a.starts_at,
        'status', a.status),
      'deposit', CASE WHEN a.deposit_status IS NULL THEN NULL ELSE jsonb_build_object(
        'cents', a.deposit_cents, 'status', a.deposit_status) END,
      'online', CASE WHEN a.online_payment_status IS NULL THEN NULL ELSE jsonb_build_object(
        'status', a.online_payment_status,
        'cents', (SELECT op.amount_cents FROM luminix.online_payments op
                   WHERE op.clinic_id = a.clinic_id AND op.appointment_id = a.id
                   ORDER BY op.created_at DESC LIMIT 1)) END,
      'pix', CASE WHEN a.deposit_status IN ('awaiting', 'reported') AND b.pix_key IS NOT NULL
        THEN jsonb_build_object(
          'keyType', b.pix_key_type,
          'key', b.pix_key,
          'holder', coalesce(b.pix_holder_name, c.name),
          'city', coalesce(primary_location.city, '')) END)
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
    LEFT JOIN luminix.booking_policies b ON b.clinic_id = a.clinic_id
    LEFT JOIN luminix.locations primary_location
      ON primary_location.clinic_id = a.clinic_id AND primary_location.is_primary
   WHERE a.clinic_id = v_link.clinic_id AND a.id = v_link.appointment_id;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION luminix.read_payment_link(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.read_payment_link(bytea) TO luminix_api;

-- "Já paguei" pelo link: same effect as the client area (the space confirms after the bank).
CREATE FUNCTION luminix.report_payment_link(p_hash bytea)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.payment_links%ROWTYPE;
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN
    RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_link FROM luminix.payment_links WHERE token_hash = p_hash;
  IF NOT FOUND THEN RAISE EXCEPTION 'Link not found' USING ERRCODE = 'P0002'; END IF;
  UPDATE luminix.appointments
     SET deposit_status = 'reported', deposit_reported_at = now(), updated_at = now()
   WHERE clinic_id = v_link.clinic_id AND id = v_link.appointment_id
     AND deposit_status = 'awaiting' AND status IN ('scheduled', 'confirmed') AND starts_at > now();
  IF NOT FOUND THEN RAISE EXCEPTION 'Deposit unavailable' USING ERRCODE = '55000'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.report_payment_link(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.report_payment_link(bytea) TO luminix_api;

-- The open Stripe Checkout of the visit (ADR-040/042), to send the person back to it.
CREATE FUNCTION luminix.payment_link_checkout(p_hash bytea)
RETURNS TABLE (account_id text, session_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_link luminix.payment_links%ROWTYPE;
BEGIN
  IF p_hash IS NULL OR octet_length(p_hash) <> 32 THEN RETURN; END IF;
  SELECT * INTO v_link FROM luminix.payment_links WHERE token_hash = p_hash;
  IF NOT FOUND THEN RETURN; END IF;
  RETURN QUERY
    SELECT op.account_id, op.session_id
      FROM luminix.online_payments op
      JOIN luminix.appointments a ON a.clinic_id = op.clinic_id AND a.id = op.appointment_id
     WHERE op.clinic_id = v_link.clinic_id AND op.appointment_id = v_link.appointment_id
       AND op.status = 'open' AND a.online_payment_status = 'awaiting'
       AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
     ORDER BY op.created_at DESC LIMIT 1;
END $$;
REVOKE ALL ON FUNCTION luminix.payment_link_checkout(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.payment_link_checkout(bytea) TO luminix_api;

-- The team records (or withdraws) the client's consent. Same rule as marketing: the first
-- consent time is kept while it stays on.
CREATE FUNCTION luminix.staff_set_client_whatsapp_consent(p_clinic uuid, p_client uuid, p_consent boolean)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_at timestamptz;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_consent IS NULL THEN
    RAISE EXCEPTION 'Invalid consent' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  UPDATE luminix.clinic_clients
     SET whatsapp_opt_in_at = CASE WHEN p_consent THEN coalesce(whatsapp_opt_in_at, now()) END
   WHERE clinic_id = p_clinic AND id = p_client
  RETURNING whatsapp_opt_in_at INTO v_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client not found' USING ERRCODE = 'P0002'; END IF;
  RETURN v_at;
END $$;
REVOKE ALL ON FUNCTION luminix.staff_set_client_whatsapp_consent(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.staff_set_client_whatsapp_consent(uuid, uuid, boolean) TO luminix_api;
