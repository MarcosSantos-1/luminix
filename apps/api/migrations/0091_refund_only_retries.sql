-- Estorno só pela regra: o dinheiro volta sozinho quando o atendimento é cancelado, quando a
-- cliente falta ou quando o pagamento chega atrasado (claim_due_refunds). A equipe não devolve
-- mais por conta própria; esta função passa a apenas repetir um estorno que a Stripe recusou, no
-- mesmo valor calculado pela regra (antes a repetição devolvia tudo, inclusive o sinal retido).
-- CREATE OR REPLACE preserva os grants da 0075.

CREATE OR REPLACE FUNCTION luminix.staff_request_refund(p_clinic uuid, p_appointment uuid)
RETURNS TABLE (clinic_id uuid, payment_id uuid, account_id text, session_id text,
  payment_intent_id text, amount_cents integer, refund_cents integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  RETURN QUERY
  UPDATE luminix.online_payments p
     SET refund_status = 'pending', refund_requested_at = now(),
         refund_cents = coalesce(p.refund_cents, p.amount_cents - p.refunded_cents)
   WHERE p.clinic_id = p_clinic AND p.appointment_id = p_appointment
     AND p.status IN ('paid', 'paid_late')
     AND p.amount_cents > p.refunded_cents
     AND p.refund_status = 'failed'
  RETURNING p.clinic_id, p.id, p.account_id, p.session_id, p.payment_intent_id,
    p.amount_cents, p.refund_cents;
  IF NOT FOUND THEN RAISE EXCEPTION 'Nothing to refund' USING ERRCODE = '55000'; END IF;
END $$;
