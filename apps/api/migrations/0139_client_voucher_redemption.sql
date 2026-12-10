-- The client uses her own voucher when she books (until now only the space could apply it).

CREATE FUNCTION luminix.client_vouchers_available(p_clinic uuid, p_client uuid)
RETURNS TABLE (id uuid, discount_type text, discount_value integer, expires_on date, service_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT v.id, v.discount_type, v.discount_value, v.expires_on, v.service_id
    FROM luminix.client_vouchers v
   WHERE v.clinic_id = p_clinic AND v.clinic_client_id = p_client
     AND p_clinic = luminix.current_clinic_id()
     AND luminix.client_owns_record(p_clinic, p_client)
     AND v.appointment_id IS NULL
     AND v.expires_on >= (now() AT TIME ZONE (
       SELECT timezone FROM luminix.clinic_settings WHERE clinic_id = p_clinic
     ))::date
   ORDER BY v.expires_on, v.created_at LIMIT 50
$$;

-- Only on the booking made in this same transaction, before any deposit or payment hold, so the
-- amounts are charged on the discounted price. The travel fee of a home visit is not discounted.
CREATE FUNCTION luminix.client_redeem_voucher(
  p_clinic uuid, p_client uuid, p_appointment uuid, p_voucher uuid
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_item luminix.client_vouchers%ROWTYPE; v_visit luminix.appointments%ROWTYPE;
  v_zone text; v_price_type text; v_base integer; v_discount integer;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_item FROM luminix.client_vouchers
    WHERE clinic_id = p_clinic AND clinic_client_id = p_client AND id = p_voucher FOR UPDATE;
  SELECT * INTO v_visit FROM luminix.appointments
    WHERE clinic_id = p_clinic AND clinic_client_id = p_client AND id = p_appointment
      AND booking_source = 'client' AND created_at = now() FOR UPDATE;
  SELECT timezone INTO v_zone FROM luminix.clinic_settings WHERE clinic_id = p_clinic;
  SELECT price_type INTO v_price_type FROM luminix.services
    WHERE clinic_id = p_clinic AND id = v_visit.service_id;
  v_base := coalesce(v_visit.price_cents, 0) - coalesce(v_visit.home_fee_cents, 0);

  IF v_item.id IS NULL OR v_visit.id IS NULL OR v_item.appointment_id IS NOT NULL
    OR v_item.expires_on < (v_visit.starts_at AT TIME ZONE v_zone)::date
    OR v_visit.client_package_id IS NOT NULL OR v_visit.requested_package_id IS NOT NULL
    OR v_price_type <> 'fixed' OR v_base <= 0
    OR (v_item.discount_type = 'service' AND v_item.service_id <> v_visit.service_id) THEN
    RAISE EXCEPTION 'Voucher unavailable' USING ERRCODE = '55000';
  END IF;

  v_discount := CASE
    WHEN v_item.discount_type = 'service' THEN v_base
    WHEN v_item.discount_type = 'percent'
      THEN round(v_base::numeric * v_item.discount_value / 100)::integer
    ELSE least(v_base, v_item.discount_value) END;
  IF v_discount <= 0 THEN
    RAISE EXCEPTION 'Voucher unavailable' USING ERRCODE = '55000';
  END IF;
  UPDATE luminix.client_vouchers SET appointment_id = p_appointment, applied_discount_cents = v_discount
    WHERE clinic_id = p_clinic AND id = p_voucher;
  UPDATE luminix.appointments SET price_cents = price_cents - v_discount, updated_at = now()
    WHERE clinic_id = p_clinic AND id = p_appointment;
  RETURN v_visit.price_cents - v_discount;
END $$;

-- A booking of hers that is canceled (by anyone, or an unpaid hold) gives the voucher back.
CREATE FUNCTION luminix.release_canceled_voucher() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE luminix.client_vouchers SET appointment_id = NULL, applied_discount_cents = NULL
    WHERE clinic_id = NEW.clinic_id AND appointment_id = NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER release_voucher AFTER UPDATE OF status ON luminix.appointments
  FOR EACH ROW WHEN (NEW.status = 'canceled' AND OLD.status <> 'canceled'
    AND NEW.booking_source = 'client')
  EXECUTE FUNCTION luminix.release_canceled_voucher();

REVOKE ALL ON FUNCTION luminix.client_vouchers_available(uuid, uuid),
  luminix.client_redeem_voucher(uuid, uuid, uuid, uuid), luminix.release_canceled_voucher() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_vouchers_available(uuid, uuid),
  luminix.client_redeem_voucher(uuid, uuid, uuid, uuid) TO luminix_api;
