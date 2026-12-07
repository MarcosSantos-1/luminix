-- Presente de tratamento avulso (ADR-049): vale 6 meses a partir do resgate. Como um pacote, a
-- sessão cancelada volta enquanto estiver no prazo. Os já resgatados sem prazo ganham os mesmos
-- 6 meses contados do resgate.

CREATE OR REPLACE FUNCTION luminix.package_from_gift(p_gift luminix.package_gifts, p_client uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_package luminix.service_packages%ROWTYPE; v_id uuid; v_today date := luminix.clinic_today();
  v_service text;
BEGIN
  IF p_gift.service_id IS NOT NULL THEN
    SELECT name INTO v_service FROM luminix.services
     WHERE clinic_id = p_gift.clinic_id AND id = p_gift.service_id;
    INSERT INTO luminix.client_packages (clinic_id, clinic_client_id, package_id, service_id, name,
        sessions_total, price_cents, sold_on, expires_on, finance_entry_id, kind, payment_plan,
        gift_id)
      VALUES (p_gift.clinic_id, p_client, NULL, p_gift.service_id, left(v_service, 120), 1,
        p_gift.amount_cents, v_today, (v_today + interval '6 months')::date,
        p_gift.finance_entry_id, 'sessions', 'paid', p_gift.id)
      RETURNING id INTO v_id;
    INSERT INTO luminix.client_package_items (clinic_id, client_package_id, service_id, sessions, position)
      VALUES (p_gift.clinic_id, v_id, p_gift.service_id, 1, 0);
  ELSE
    SELECT * INTO v_package FROM luminix.service_packages
     WHERE clinic_id = p_gift.clinic_id AND id = p_gift.package_id;
    INSERT INTO luminix.client_packages (clinic_id, clinic_client_id, package_id, service_id, name,
        sessions_total, price_cents, sold_on, expires_on, finance_entry_id, kind, duration_minutes,
        payment_plan, gift_id)
      VALUES (p_gift.clinic_id, p_client, v_package.id, v_package.service_id, v_package.name,
        v_package.sessions, p_gift.amount_cents, v_today,
        CASE WHEN v_package.validity_days IS NULL THEN NULL ELSE v_today + v_package.validity_days END,
        p_gift.finance_entry_id, v_package.kind, v_package.duration_minutes, 'paid', p_gift.id)
      RETURNING id INTO v_id;
    INSERT INTO luminix.client_package_items (clinic_id, client_package_id, service_id, sessions, position)
      SELECT p_gift.clinic_id, v_id, service_id, sessions, position
        FROM luminix.service_package_items
       WHERE clinic_id = p_gift.clinic_id AND package_id = v_package.id;
  END IF;
  INSERT INTO luminix.client_package_payments (clinic_id, client_package_id, finance_entry_id)
    VALUES (p_gift.clinic_id, v_id, p_gift.finance_entry_id);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION luminix.read_package_gift(p_token text, p_open boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_gift luminix.package_gifts%ROWTYPE; v_state text; v_item jsonb;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN RETURN NULL; END IF;
  SELECT * INTO v_gift FROM luminix.package_gifts WHERE link_token = p_token;
  IF NOT FOUND OR v_gift.status IN ('awaiting', 'expired') THEN RETURN NULL; END IF;
  v_state := CASE
    WHEN v_gift.status IN ('claimed', 'kept') THEN 'claimed'
    WHEN v_gift.claim_until < luminix.clinic_today() THEN 'expired'
    ELSE 'ready' END;
  IF p_open AND v_state = 'ready' AND v_gift.opened_at IS NULL THEN
    UPDATE luminix.package_gifts SET opened_at = now()
     WHERE clinic_id = v_gift.clinic_id AND id = v_gift.id;
  END IF;
  IF v_gift.service_id IS NOT NULL THEN
    SELECT jsonb_build_object('name', s.name, 'kind', 'service', 'sessions', 1,
        'validityDays', (luminix.clinic_today() + interval '6 months')::date - luminix.clinic_today(),
        'validityMonths', 6, 'durationMinutes', s.duration_minutes,
        'items', jsonb_build_array(jsonb_build_object('name', s.name, 'sessions', 1)))
      INTO v_item FROM luminix.services s
     WHERE s.clinic_id = v_gift.clinic_id AND s.id = v_gift.service_id;
  ELSE
    SELECT jsonb_build_object(
        'name', p.name, 'kind', p.kind, 'sessions', p.sessions, 'validityDays', p.validity_days,
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'sessions', i.sessions)
                                            ORDER BY i.position, s.name)
                             FROM luminix.service_package_items i
                             JOIN luminix.services s ON s.clinic_id = i.clinic_id AND s.id = i.service_id
                            WHERE i.clinic_id = p.clinic_id AND i.package_id = p.id), '[]'::jsonb))
      INTO v_item FROM luminix.service_packages p
     WHERE p.clinic_id = v_gift.clinic_id AND p.id = v_gift.package_id;
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'state', v_state,
      'recipientName', v_gift.recipient_name,
      'buyerName', split_part(btrim(b.display_name), ' ', 1),
      'message', CASE WHEN v_state = 'ready' THEN v_gift.message END,
      'claimUntil', v_gift.claim_until,
      'package', v_item,
      'clinic', jsonb_build_object(
        'name', c.name,
        'slug', CASE WHEN cp.public_enabled THEN c.slug END,
        'theme', st.theme,
        'logoKey', logo.large_object_key))
      FROM luminix.clinics c
      JOIN luminix.clinic_clients b ON b.clinic_id = v_gift.clinic_id AND b.id = v_gift.buyer_client_id
      LEFT JOIN luminix.clinic_profiles cp ON cp.clinic_id = c.id
      LEFT JOIN luminix.media_assets logo ON logo.clinic_id = c.id
        AND logo.id = cp.logo_asset_id AND logo.status = 'ready'
      LEFT JOIN luminix.clinic_settings st ON st.clinic_id = c.id
     WHERE c.id = v_gift.clinic_id);
END $$;

UPDATE luminix.client_packages cp
   SET expires_on = (cp.sold_on + interval '6 months')::date
  FROM luminix.package_gifts g
 WHERE g.clinic_id = cp.clinic_id AND g.id = cp.gift_id AND g.service_id IS NOT NULL
   AND cp.expires_on IS NULL;
