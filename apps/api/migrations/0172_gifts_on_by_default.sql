-- Gifts are on by default once the space can be paid for them: payments in the app, or a deposit
-- with a Pix key. gift_pix becomes her choice: NULL = default, true/false = what she picked.

ALTER TABLE luminix.booking_policies
  ALTER COLUMN gift_pix DROP NOT NULL,
  ALTER COLUMN gift_pix DROP DEFAULT;
-- The switch had just been created: "off" was the default, not a choice.
UPDATE luminix.booking_policies SET gift_pix = NULL WHERE gift_pix = false;

CREATE FUNCTION luminix.gifts_enabled(p_clinic uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(
    (SELECT b.gift_pix FROM luminix.booking_policies b WHERE b.clinic_id = p_clinic),
    coalesce((SELECT o.app FROM luminix.package_payment_options(p_clinic) o), false)
      OR coalesce((SELECT b.deposit_scope <> 'none' AND b.pix_key IS NOT NULL
                     FROM luminix.booking_policies b WHERE b.clinic_id = p_clinic), false))
$$;
REVOKE ALL ON FUNCTION luminix.gifts_enabled(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.gifts_enabled(uuid) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.gift_pix_ready(p_clinic uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.gifts_enabled(p_clinic)
     AND coalesce((SELECT b.pix_key IS NOT NULL
                     FROM luminix.booking_policies b WHERE b.clinic_id = p_clinic), false)
     AND NOT coalesce((SELECT o.app FROM luminix.package_payment_options(p_clinic) o), false)
$$;

CREATE OR REPLACE FUNCTION luminix.staff_set_gift_pix(p_clinic uuid, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_enabled IS NULL THEN
    RAISE EXCEPTION 'Invalid setting' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  UPDATE luminix.booking_policies SET gift_pix = p_enabled
   WHERE clinic_id = p_clinic
     AND (NOT p_enabled OR pix_key IS NOT NULL
       OR coalesce((SELECT o.app FROM luminix.package_payment_options(p_clinic) o), false));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pix key missing' USING ERRCODE = '55000';
  END IF;
END $$;
