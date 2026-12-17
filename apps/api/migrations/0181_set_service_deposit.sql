-- Sinal escolhido no próprio serviço (Serviços → Editar → Sinal). Usa as mesmas colunas das
-- Regras (deposit_required, deposit_percent_override, deposit_fixed_cents). Ligar o sinal de um
-- serviço num espaço que está com o sinal desligado passa a política para "serviços escolhidos".
CREATE FUNCTION luminix.set_service_deposit(
  p_clinic uuid, p_service uuid, p_required boolean, p_mode text, p_percent integer, p_cents integer
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_required IS NULL
    OR p_mode NOT IN ('inherit', 'percent', 'fixed')
    OR (p_mode = 'percent' AND (p_percent IS NULL OR p_percent NOT BETWEEN 1 AND 100))
    OR (p_mode = 'fixed' AND (p_cents IS NULL OR p_cents NOT BETWEEN 1 AND 100000000)) THEN
    RAISE EXCEPTION 'Invalid deposit' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'service:manage');
  UPDATE luminix.services SET
      deposit_required = p_required,
      deposit_percent_override = CASE WHEN p_mode = 'percent' THEN p_percent END,
      deposit_fixed_cents = CASE WHEN p_mode = 'fixed' THEN p_cents END
    WHERE clinic_id = p_clinic AND id = p_service;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service not found' USING ERRCODE = '22023'; END IF;
  IF p_required THEN
    UPDATE luminix.booking_policies SET deposit_scope = 'selected', updated_at = now()
     WHERE clinic_id = p_clinic AND deposit_scope = 'none';
  END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_service_deposit(uuid, uuid, boolean, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_service_deposit(uuid, uuid, boolean, text, integer, integer) TO luminix_api;
