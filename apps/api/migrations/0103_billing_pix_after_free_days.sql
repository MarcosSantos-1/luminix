-- Assinatura (ADR-039): quem paga adiantado não perde os dias que já tem. O Pix passa a somar a
-- partir do fim dos dias grátis, pagos ou de cortesia (antes ignorava o teste grátis e a cortesia).
-- No cartão a API adia a primeira cobrança para essa mesma data. Troca só o corpo da função.
CREATE OR REPLACE FUNCTION luminix.apply_billing_event(
  p_event text, p_type text, p_clinic uuid, p_kind text, p_plan text,
  p_card_status text, p_period_end timestamptz, p_cancel_at_end boolean,
  p_customer text, p_subscription text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_sub luminix.clinic_subscriptions%ROWTYPE; v_from timestamptz;
BEGIN
  IF p_event !~ '^evt_' OR p_kind NOT IN ('pix_paid', 'card_paid', 'card_period', 'card_canceled')
     OR (p_plan IS NOT NULL AND p_plan NOT IN ('monthly', 'annual')) THEN
    RAISE EXCEPTION 'Invalid billing event' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.clinics WHERE id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Clinic not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO luminix.billing_events (clinic_id, event_id, event_type)
    VALUES (p_clinic, p_event, left(p_type, 80))
  ON CONFLICT (event_id) DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO luminix.clinic_subscriptions (clinic_id) VALUES (p_clinic)
    ON CONFLICT (clinic_id) DO NOTHING;
  SELECT * INTO v_sub FROM luminix.clinic_subscriptions WHERE clinic_id = p_clinic FOR UPDATE;
  -- Never move a customer or subscription from another clinic onto this one.
  IF (p_customer IS NOT NULL AND v_sub.stripe_customer_id IS NOT NULL
        AND v_sub.stripe_customer_id <> p_customer)
     OR (p_kind <> 'pix_paid' AND p_subscription IS NOT NULL
        AND v_sub.stripe_subscription_id IS NOT NULL
        AND v_sub.stripe_subscription_id <> p_subscription
        AND v_sub.card_status IN ('active', 'past_due')) THEN
    RAISE EXCEPTION 'Billing owner mismatch' USING ERRCODE = '42501';
  END IF;

  IF p_kind = 'pix_paid' THEN
    v_from := greatest(now(), v_sub.paid_until, v_sub.complimentary_until,
      coalesce(v_sub.trial_ends_at, (
        SELECT coalesce(d.completed_at, c.created_at) + interval '12 days'
          FROM luminix.clinics c
          LEFT JOIN luminix.onboarding_drafts d ON d.clinic_id = c.id
         WHERE c.id = p_clinic AND c.status = 'active')));
    UPDATE luminix.clinic_subscriptions
       SET plan = p_plan, payment_method = 'pix',
           paid_until = v_from + CASE WHEN p_plan = 'annual' THEN interval '1 year'
                                      ELSE interval '1 month' END,
           stripe_customer_id = coalesce(stripe_customer_id, p_customer), updated_at = now()
     WHERE clinic_id = p_clinic;
  ELSIF p_kind = 'card_paid' THEN
    -- The status stays with the subscription events; a paid invoice only moves the date.
    UPDATE luminix.clinic_subscriptions
       SET plan = coalesce(p_plan, plan), payment_method = 'card',
           paid_until = greatest(paid_until, p_period_end),
           stripe_customer_id = coalesce(stripe_customer_id, p_customer),
           stripe_subscription_id = coalesce(stripe_subscription_id, p_subscription),
           updated_at = now()
     WHERE clinic_id = p_clinic;
  ELSIF v_sub.card_status = 'canceled' AND v_sub.stripe_subscription_id = p_subscription THEN
    -- A canceled Stripe subscription never comes back: this is a late delivery.
    RETURN false;
  ELSIF p_kind = 'card_period' THEN
    UPDATE luminix.clinic_subscriptions
       SET plan = coalesce(p_plan, plan), payment_method = 'card', card_status = p_card_status,
           cancel_at_period_end = coalesce(p_cancel_at_end, false),
           stripe_customer_id = coalesce(stripe_customer_id, p_customer),
           stripe_subscription_id = coalesce(p_subscription, stripe_subscription_id),
           updated_at = now()
     WHERE clinic_id = p_clinic;
  ELSE
    UPDATE luminix.clinic_subscriptions
       SET card_status = 'canceled', cancel_at_period_end = false,
           stripe_subscription_id = coalesce(p_subscription, stripe_subscription_id),
           updated_at = now()
     WHERE clinic_id = p_clinic;
  END IF;
  RETURN true;
END $$;
