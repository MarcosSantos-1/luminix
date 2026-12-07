-- Presente (ADR-049): avisa a compradora por push quando o pagamento do presente é confirmado
-- (o retorno da Stripe pode não voltar ao app; o aviso garante que ela saiba que pode enviar).

CREATE OR REPLACE FUNCTION luminix.apply_gift_payment(
  p_event text, p_type text, p_account text, p_session text, p_intent text, p_outcome text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_buyer text; v_entry uuid; v_identity uuid;
BEGIN
  IF p_event !~ '^evt_' OR p_outcome NOT IN ('paid', 'expired') THEN
    RAISE EXCEPTION 'Invalid payment event' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_gift FROM luminix.package_gifts WHERE session_id = p_session FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown'; END IF;
  IF v_gift.account_id IS DISTINCT FROM p_account THEN
    RAISE EXCEPTION 'Payment owner mismatch' USING ERRCODE = '42501';
  END IF;
  INSERT INTO luminix.connect_events (clinic_id, event_id, event_type)
    VALUES (v_gift.clinic_id, p_event, left(p_type, 80))
  ON CONFLICT (event_id) DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;
  IF v_gift.paid_at IS NOT NULL THEN RETURN 'already_paid'; END IF;

  IF p_outcome = 'expired' THEN
    UPDATE luminix.package_gifts SET status = 'expired', updated_at = now()
     WHERE clinic_id = v_gift.clinic_id AND id = v_gift.id AND status = 'awaiting';
    RETURN 'expired';
  END IF;

  SELECT display_name INTO v_buyer FROM luminix.clinic_clients
   WHERE clinic_id = v_gift.clinic_id AND id = v_gift.buyer_client_id;
  INSERT INTO luminix.finance_entries
    (clinic_id, kind, amount_cents, occurred_on, description, category, method)
  VALUES (v_gift.clinic_id, 'income', v_gift.amount_cents, luminix.clinic_today(),
    left('Presente pelo app · ' || coalesce(v_buyer, 'Cliente') || ' para ' || v_gift.recipient_name, 160),
    'Pacotes', CASE WHEN v_gift.payment_method = 'pix' THEN 'pix' ELSE 'credit' END)
  RETURNING id INTO v_entry;
  UPDATE luminix.package_gifts
     SET status = 'ready', paid_at = now(), finance_entry_id = v_entry,
         claim_until = luminix.clinic_today() + 90,
         payment_intent_id = coalesce(p_intent, payment_intent_id), updated_at = now()
   WHERE clinic_id = v_gift.clinic_id AND id = v_gift.id;
  -- The buyer hears it at once, even with the app closed: the link is ready to send.
  SELECT pr.identity_id INTO v_identity
    FROM luminix.clinic_clients b JOIN luminix.client_profiles pr ON pr.id = b.client_profile_id
   WHERE b.clinic_id = v_gift.clinic_id AND b.id = v_gift.buyer_client_id;
  IF v_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (v_gift.clinic_id, 'client', 'bookings', v_identity, 'Pagamento do presente confirmado',
      'Agora é só enviar o link para ' || split_part(btrim(v_gift.recipient_name), ' ', 1) || '.',
      '/cliente/presentes');
  END IF;
  RETURN 'paid';
END $$;
