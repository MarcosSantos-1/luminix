-- Quem cancela decide o estorno: cancelamento feito pelo espaço devolve tudo. O sinal só pode
-- ficar com o espaço quando foi a cliente que pediu (pelo app, pelo link, excluindo a conta ou
-- avisando a equipe, que marca isso ao cancelar).

ALTER TABLE luminix.appointments DROP CONSTRAINT appointments_cancellation_origin_check;
ALTER TABLE luminix.appointments ADD CONSTRAINT appointments_cancellation_origin_check
  CHECK (cancellation_origin IS NULL OR cancellation_origin IN
    ('schedule_change', 'deposit_expired', 'payment_expired', 'clinic', 'client_request'));

-- Chamada logo após cancel_appointment, na mesma transação.
CREATE FUNCTION luminix.mark_client_requested_cancel(p_clinic uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  UPDATE luminix.appointments SET cancellation_origin = 'client_request'
   WHERE clinic_id = p_clinic AND id = p_appointment AND status = 'canceled'
     AND cancellation_origin = 'clinic';
END $$;
REVOKE ALL ON FUNCTION luminix.mark_client_requested_cancel(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.mark_client_requested_cancel(uuid, uuid) TO luminix_api;

-- Igual à de 0075, devolvendo tudo quando o espaço cancela.
CREATE OR REPLACE FUNCTION luminix.claim_due_refunds(p_ref text)
RETURNS TABLE (clinic_id uuid, payment_id uuid, account_id text, session_id text,
  payment_intent_id text, amount_cents integer, refund_cents integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_clinic uuid := luminix.resolve_clinic_ref(p_ref); r record;
        v_give integer; v_reason text; v_when timestamptz; v_notice integer;
BEGIN
  IF v_clinic IS NULL THEN RETURN; END IF;
  FOR r IN
    SELECT p.id, p.clinic_id, p.account_id, p.session_id, p.payment_intent_id, p.amount_cents,
           p.refund_status, p.refund_cents, p.refund_reason, p.deposit_cap_cents,
           p.late_retention_percent, p.no_show_retention_percent, p.status AS pay_status,
           a.status AS visit_status, a.cancellation_origin, a.starts_at, a.canceled_at, a.updated_at, a.service_id
      FROM luminix.online_payments p
      JOIN luminix.appointments a ON a.clinic_id = p.clinic_id AND a.id = p.appointment_id
     WHERE p.clinic_id = v_clinic
       AND p.status IN ('paid', 'paid_late')
       AND p.kind <> 'package'
       AND ((p.refund_status IS NULL AND (p.status = 'paid_late' OR a.status IN ('canceled', 'no_show')))
         OR (p.refund_status = 'pending' AND p.refund_requested_at < now() - interval '10 minutes'))
     ORDER BY p.paid_at
     LIMIT 20
     FOR UPDATE OF p SKIP LOCKED
  LOOP
    IF r.refund_status = 'pending' THEN
      v_give := coalesce(r.refund_cents, r.amount_cents);
      v_reason := coalesce(r.refund_reason, 'canceled');
    ELSIF r.pay_status = 'paid_late' THEN
      v_give := r.amount_cents;
      v_reason := 'paid_late';
    ELSIF r.visit_status = 'no_show' THEN
      v_give := r.amount_cents - least(r.deposit_cap_cents,
        round(r.amount_cents * r.no_show_retention_percent / 100.0)::integer);
      v_reason := 'no_show';
    ELSE
      v_notice := luminix.client_change_deadline_minutes(r.clinic_id, r.service_id);
      v_when := coalesce(r.canceled_at, r.updated_at, now());
      IF r.cancellation_origin IN ('clinic', 'schedule_change')
         OR v_when <= r.starts_at - make_interval(mins => v_notice) THEN
        v_give := r.amount_cents;
      ELSE
        v_give := r.amount_cents - least(r.deposit_cap_cents,
          round(r.amount_cents * r.late_retention_percent / 100.0)::integer);
      END IF;
      v_reason := 'canceled';
    END IF;
    v_give := greatest(0, least(v_give, r.amount_cents));
    IF v_give = 0 THEN
      UPDATE luminix.online_payments AS pay
         SET refund_status = 'retained', refund_cents = 0, refund_requested_at = now(),
             refund_reason = coalesce(pay.refund_reason, v_reason)
       WHERE pay.clinic_id = r.clinic_id AND pay.id = r.id;
    ELSE
      UPDATE luminix.online_payments AS pay
         SET refund_status = 'pending', refund_cents = v_give, refund_requested_at = now(),
             refund_reason = coalesce(pay.refund_reason, v_reason)
       WHERE pay.clinic_id = r.clinic_id AND pay.id = r.id;
      clinic_id := r.clinic_id;
      payment_id := r.id;
      account_id := r.account_id;
      session_id := r.session_id;
      payment_intent_id := r.payment_intent_id;
      amount_cents := r.amount_cents;
      refund_cents := v_give;
      RETURN NEXT;
    END IF;
  END LOOP;
END $$;
