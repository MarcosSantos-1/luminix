-- Account deletion asked by the person in the app (ADR-047; App Store 5.1.1(v), LGPD art. 18).
-- Future visits are canceled under the same rules as any client cancellation, personal and health
-- data are erased, and the space keeps its visit and money history under an anonymous record.
-- Additive: two functions, no schema change.

-- What deleting would do, so the person decides knowing it.
CREATE FUNCTION luminix.client_deletion_preview()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH mine AS (
    SELECT cc.clinic_id, cc.id, c.name AS space
      FROM luminix.client_profiles p
      JOIN luminix.clinic_clients cc ON cc.client_profile_id = p.id
      JOIN luminix.clinics c ON c.id = cc.clinic_id
     WHERE p.identity_id = luminix.client_identity()
  )
  SELECT jsonb_build_object(
    'appointments', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'space', m.space, 'service', s.name, 'startsAt', a.starts_at,
          -- Same math as claim_due_refunds for a cancellation made now.
          'paidCents', op.amount_cents,
          'refundCents', CASE
            WHEN op.amount_cents IS NULL THEN NULL
            WHEN now() <= a.starts_at - make_interval(
              mins => luminix.client_change_deadline_minutes(a.clinic_id, a.service_id))
              THEN op.amount_cents
            ELSE op.amount_cents - least(op.deposit_cap_cents,
              round(op.amount_cents * op.late_retention_percent / 100.0)::integer)
          END,
          -- Pix sent straight to the space: nothing here can return it.
          'manualDepositCents', CASE
            WHEN op.amount_cents IS NULL AND a.deposit_status IN ('reported', 'confirmed')
            THEN a.deposit_cents END
        ) ORDER BY a.starts_at)
        FROM mine m
        JOIN luminix.appointments a ON a.clinic_id = m.clinic_id AND a.clinic_client_id = m.id
          AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
        JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
        LEFT JOIN LATERAL (
          SELECT o.amount_cents, o.deposit_cap_cents, o.late_retention_percent
            FROM luminix.online_payments o
           WHERE o.clinic_id = a.clinic_id AND o.appointment_id = a.id AND o.status = 'paid'
             AND o.kind <> 'package' AND o.refund_status IS NULL
           ORDER BY o.created_at DESC LIMIT 1) op ON true
    ), '[]'::jsonb),
    'packages', coalesce((
      SELECT jsonb_agg(jsonb_build_object('space', m.space, 'name', k.name) ORDER BY m.space)
        FROM mine m
        JOIN luminix.client_packages k ON k.clinic_id = m.clinic_id AND k.clinic_client_id = m.id
       WHERE k.status = 'active' AND (k.expires_on IS NULL OR k.expires_on >= current_date)
         AND k.sessions_total > (SELECT count(*) FROM luminix.appointments u
               WHERE u.clinic_id = k.clinic_id AND u.client_package_id = k.id
                 AND u.status IN ('completed', 'no_show'))
    ), '[]'::jsonb),
    -- Someone who also manages a space keeps that access: only the client side is erased.
    'staffSpaces', coalesce((
      SELECT jsonb_agg(c.name ORDER BY c.name)
        FROM luminix.clinic_memberships m
        JOIN luminix.clinics c ON c.id = m.clinic_id AND c.status IN ('draft', 'active', 'suspended')
       WHERE m.identity_id = luminix.client_identity() AND m.status = 'active'
    ), '[]'::jsonb)
  )
$$;

-- Erases the client side of the verified person. Returns what the API still has to do outside the
-- database: refunds per clinic, saved cards at Stripe and whether the sign-in account may go.
CREATE FUNCTION luminix.client_delete_account()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_identity uuid := luminix.client_identity();
  v_profile uuid := luminix.client_profile_id();
  v_clinics jsonb := '[]'::jsonb;
  v_customers jsonb := '[]'::jsonb;
  r record;
BEGIN
  FOR r IN
    SELECT cc.clinic_id, cc.id FROM luminix.clinic_clients cc
     WHERE cc.client_profile_id = v_profile ORDER BY cc.clinic_id
  LOOP
    PERFORM set_config('luminix.clinic_id', r.clinic_id::text, true);

    -- Canceled first, while the record still says who did it (the space is notified).
    UPDATE luminix.appointments
       SET status = 'canceled', canceled_at = coalesce(canceled_at, now()), updated_at = now(),
           status_note = 'Cliente excluiu a conta no app'
     WHERE clinic_id = r.clinic_id AND clinic_client_id = r.id
       AND status IN ('scheduled', 'confirmed') AND starts_at > now();

    UPDATE luminix.appointments
       SET home_address = 'Endereço removido', home_lat = NULL, home_lng = NULL
     WHERE clinic_id = r.clinic_id AND clinic_client_id = r.id AND at_home;

    SELECT v_customers || coalesce(jsonb_agg(jsonb_build_object(
             'account', k.account_id, 'customer', k.customer_id)), '[]'::jsonb)
      INTO v_customers
      FROM luminix.client_stripe_customers k
     WHERE k.clinic_id = r.clinic_id AND k.clinic_client_id = r.id;
    DELETE FROM luminix.client_stripe_customers
     WHERE clinic_id = r.clinic_id AND clinic_client_id = r.id;

    DELETE FROM luminix.staff_anamneses WHERE clinic_id = r.clinic_id AND id = r.id;

    -- Photos of the person leave the library (trash) and lose the link to the record.
    UPDATE luminix.media_items
       SET status = 'trashed', trashed_at = coalesce(trashed_at, now()), client_id = NULL,
           title = NULL
     WHERE clinic_id = r.clinic_id AND (client_id = r.id OR folder_id IN (
       SELECT f.id FROM luminix.media_folders f
        WHERE f.clinic_id = r.clinic_id AND f.client_id = r.id));
    UPDATE luminix.media_folders
       SET status = 'archived', client_id = NULL, name = 'Conta excluída'
     WHERE clinic_id = r.clinic_id AND client_id = r.id;

    UPDATE luminix.clinic_clients
       SET client_profile_id = NULL, display_name = 'Conta excluída', contact_phone = NULL,
           contact_email = NULL, birth_date = NULL, sex = NULL, tax_id = NULL, notes = NULL,
           photo_asset_id = NULL, client_anamnesis = NULL, client_photo_data = NULL,
           anamnesis_shared = false, anamnesis_filled_by = NULL, discovery_source = NULL,
           anamnesis_requested_at = NULL, marketing_opt_in = false, marketing_opt_in_at = NULL,
           status = 'archived', client_removed_at = coalesce(client_removed_at, now()),
           updated_at = now()
     WHERE clinic_id = r.clinic_id AND id = r.id;

    v_clinics := v_clinics || to_jsonb(r.clinic_id::text);
  END LOOP;

  DELETE FROM luminix.push_subscriptions WHERE identity_id = v_identity AND audience = 'client';
  DELETE FROM luminix.push_outbox WHERE identity_id = v_identity AND audience = 'client';
  DELETE FROM luminix.client_profiles WHERE id = v_profile;

  RETURN jsonb_build_object(
    'clinics', v_clinics,
    'customers', v_customers,
    'staff', EXISTS (SELECT 1 FROM luminix.clinic_memberships
                      WHERE identity_id = v_identity AND status = 'active'));
END $$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'luminix.client_deletion_preview()', 'luminix.client_delete_account()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO luminix_api', fn);
  END LOOP;
END $$;
