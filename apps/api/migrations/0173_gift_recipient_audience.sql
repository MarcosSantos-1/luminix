-- A gift of a treatment the space only does on women (or men) cannot go to the other sex.
-- Same rule as booking: the service's audience and who attends it.

CREATE FUNCTION luminix.service_serves(p_clinic uuid, p_service uuid, p_sex text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH wanted AS (SELECT CASE p_sex WHEN 'female' THEN 'women' ELSE 'men' END AS a),
  linked AS (
    SELECT professional_id, audience FROM luminix.professional_services
     WHERE clinic_id = p_clinic AND service_id = p_service),
  team AS (
    SELECT p.audience, l.audience AS link_audience FROM luminix.professionals p
      LEFT JOIN linked l ON l.professional_id = p.id
     WHERE p.clinic_id = p_clinic AND p.status = 'active' AND p.attends
       AND (NOT EXISTS (SELECT 1 FROM linked) OR l.professional_id IS NOT NULL))
  SELECT EXISTS (SELECT 1 FROM luminix.services s, wanted w
                  WHERE s.clinic_id = p_clinic AND s.id = p_service
                    AND coalesce(s.audience, 'all') IN ('all', w.a))
     AND (NOT EXISTS (SELECT 1 FROM team) OR EXISTS (
       SELECT 1 FROM team t, wanted w
        WHERE coalesce(t.audience, 'all') IN ('all', w.a)
          AND coalesce(t.link_audience, 'all') IN ('all', w.a)))
$$;
REVOKE ALL ON FUNCTION luminix.service_serves(uuid, uuid, text) FROM PUBLIC;

-- The treatments a gift carries: one service, or every service of its package.
CREATE FUNCTION luminix.gift_services(p_clinic uuid, p_package uuid, p_service uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT p_service WHERE p_service IS NOT NULL
  UNION
  SELECT service_id FROM luminix.service_package_items
   WHERE clinic_id = p_clinic AND package_id = p_package AND p_service IS NULL
$$;
REVOKE ALL ON FUNCTION luminix.gift_services(uuid, uuid, uuid) FROM PUBLIC;

-- NULL: anyone. 'women' / 'men': only them. 'none': nobody can use all of it.
CREATE FUNCTION luminix.gift_audience(p_clinic uuid, p_package uuid, p_service uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH can AS (
    SELECT coalesce(bool_and(luminix.service_serves(p_clinic, s, 'female')), true) AS women,
           coalesce(bool_and(luminix.service_serves(p_clinic, s, 'male')), true) AS men
      FROM luminix.gift_services(p_clinic, p_package, p_service) s)
  SELECT CASE WHEN women AND men THEN NULL WHEN women THEN 'women' WHEN men THEN 'men'
    ELSE 'none' END FROM can
$$;
REVOKE ALL ON FUNCTION luminix.gift_audience(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.gift_audience(uuid, uuid, uuid) TO luminix_api;

-- For the public gift page: the link is the credential.
CREATE FUNCTION luminix.gift_link_audience(p_token text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.gift_audience(g.clinic_id, g.package_id, g.service_id)
    FROM luminix.package_gifts g WHERE g.link_token = p_token
$$;
REVOKE ALL ON FUNCTION luminix.gift_link_audience(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.gift_link_audience(text) TO luminix_api;

-- Claiming (or the buyer keeping it) is where the person is known: refused here, and the whole
-- claim is undone with it.
CREATE FUNCTION luminix.check_gift_recipient() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_client uuid := coalesce(NEW.claimed_client_id, NEW.buyer_client_id); v_sex text;
BEGIN
  IF luminix.gift_audience(NEW.clinic_id, NEW.package_id, NEW.service_id) IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(c.sex, luminix.anamnesis_field(p.anamnesis, 'sex')) INTO v_sex
    FROM luminix.clinic_clients c
    LEFT JOIN luminix.client_profiles p ON p.id = c.client_profile_id
   WHERE c.clinic_id = NEW.clinic_id AND c.id = v_client;
  IF v_sex IS NULL OR v_sex NOT IN ('female', 'male') THEN
    RAISE EXCEPTION 'Client sex required' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM luminix.gift_services(NEW.clinic_id, NEW.package_id, NEW.service_id) s
              WHERE NOT luminix.service_serves(NEW.clinic_id, s, v_sex)) THEN
    RAISE EXCEPTION 'Service audience mismatch' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.check_gift_recipient() FROM PUBLIC;
CREATE TRIGGER gift_recipient_audience BEFORE UPDATE OF status ON luminix.package_gifts
  FOR EACH ROW WHEN (NEW.status IN ('claimed', 'kept') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION luminix.check_gift_recipient();
