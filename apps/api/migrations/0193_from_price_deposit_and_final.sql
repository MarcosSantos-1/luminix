-- "A partir de": o sinal vale sobre o valor inicial, e o valor final pode subir no atendimento.

CREATE OR REPLACE FUNCTION luminix.service_requires_deposit(p_clinic uuid, p_service uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM luminix.booking_policies b
      JOIN luminix.services s ON s.clinic_id = b.clinic_id
     WHERE b.clinic_id = p_clinic AND s.id = p_service AND s.status = 'active'
       AND b.deposit_scope = 'selected' AND s.deposit_required
       AND s.price_type IN ('fixed', 'from') AND s.price_cents > 0
       AND (b.pix_key IS NOT NULL OR luminix.clinic_online_ready(p_clinic)))
$$;

-- Quem cuida do financeiro define qualquer valor. A equipe (só agenda) pode aumentar o valor de um
-- serviço "a partir de", nunca baixar, e continua sem registrar pagamento.
CREATE OR REPLACE FUNCTION luminix.set_appointment_agreed_price(p_clinic uuid, p_appointment uuid, p_price integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_identity uuid := nullif(current_setting('luminix.identity_id', true), '')::uuid;
        v_money boolean := true;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR p_price IS NULL OR p_price NOT BETWEEN 0 AND 100000000 THEN
    RAISE EXCEPTION 'Invalid price' USING ERRCODE = '22023';
  END IF;
  BEGIN
    PERFORM 1 FROM luminix.authorize_staff_clinic(v_identity, p_clinic, 'finance:manage');
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM 1 FROM luminix.authorize_staff_clinic(v_identity, p_clinic, 'agenda:manage');
    v_money := false;
  END;
  UPDATE luminix.appointments a SET price_cents = p_price, price_agreed_at = now(),
      updated_at = now()
    FROM luminix.services s
   WHERE a.clinic_id = p_clinic AND a.id = p_appointment
     AND s.clinic_id = a.clinic_id AND s.id = a.service_id
     AND s.price_type IN ('quote', 'from')
     AND (v_money OR (s.price_type = 'from' AND p_price >= coalesce(a.price_cents, 0)))
     AND a.client_package_id IS NULL
     AND a.status IN ('scheduled', 'confirmed', 'completed')
     -- Never below what was already received for this visit.
     AND p_price >= luminix.appointment_paid_cents(p_clinic, p_appointment);
  IF NOT FOUND THEN RAISE EXCEPTION 'Price unavailable' USING ERRCODE = '55000'; END IF;
END $$;
