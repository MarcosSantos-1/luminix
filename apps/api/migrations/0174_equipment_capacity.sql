-- One machine treats one person at a time, whoever the professional is. The space says how many
-- it has of each.

ALTER TABLE luminix.resources
  ADD COLUMN units smallint NOT NULL DEFAULT 1 CHECK (units BETWEEN 1 AND 20);

CREATE FUNCTION luminix.set_equipment_units(p_clinic uuid, p_equipment uuid, p_units integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR p_units IS NULL OR p_units NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Invalid equipment' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'service:manage');
  UPDATE luminix.resources SET units = p_units
   WHERE clinic_id = p_clinic AND id = p_equipment AND type = 'equipment';
  IF NOT FOUND THEN RAISE EXCEPTION 'Equipment not found' USING ERRCODE = 'P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_equipment_units(uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_equipment_units(uuid, uuid, integer) TO luminix_api;

-- The machines of a visit (its service and, in a combo she has, every service of it).
CREATE FUNCTION luminix.visit_equipment(p_clinic uuid, p_service uuid, p_package uuid)
RETURNS TABLE (resource_id uuid, units smallint)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT DISTINCT r.id, r.units FROM (
      SELECT p_service AS id
      UNION
      SELECT i.service_id FROM luminix.client_package_items i
        JOIN luminix.client_packages p ON p.clinic_id = i.clinic_id AND p.id = i.client_package_id
       WHERE i.clinic_id = p_clinic AND p.id = p_package AND p.kind = 'combo'
    ) wanted
    JOIN luminix.service_resources sr ON sr.clinic_id = p_clinic AND sr.service_id = wanted.id
    JOIN luminix.resources r ON r.clinic_id = sr.clinic_id AND r.id = sr.resource_id
   WHERE r.type = 'equipment' AND r.status = 'active'
$$;

-- Each use of those machines by other visits inside the window.
CREATE FUNCTION luminix.equipment_usage(p_clinic uuid, p_service uuid, p_package uuid,
  p_from timestamptz, p_to timestamptz, p_ignore uuid)
RETURNS TABLE (resource_id uuid, units smallint, starts_at timestamptz, ends_at timestamptz)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT w.resource_id, w.units, a.starts_at, a.ends_at
    FROM luminix.visit_equipment(p_clinic, p_service, p_package) w
    JOIN luminix.appointments a ON a.clinic_id = p_clinic
     AND a.status IN ('scheduled', 'confirmed')
     AND a.starts_at < p_to AND a.ends_at > p_from
     AND a.id IS DISTINCT FROM p_ignore
   WHERE EXISTS (SELECT 1 FROM luminix.visit_equipment(p_clinic, a.service_id, a.client_package_id) u
                  WHERE u.resource_id = w.resource_id)
$$;

-- True when some machine of this visit is already fully taken at some moment of it.
CREATE FUNCTION luminix.equipment_full(p_clinic uuid, p_service uuid, p_package uuid,
  p_from timestamptz, p_to timestamptz, p_ignore uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH used AS (
    SELECT * FROM luminix.equipment_usage(p_clinic, p_service, p_package, p_from, p_to, p_ignore))
  SELECT EXISTS (
    SELECT 1 FROM used point
     WHERE (SELECT count(*) FROM used other
             WHERE other.resource_id = point.resource_id
               AND other.starts_at <= greatest(point.starts_at, p_from)
               AND other.ends_at > greatest(point.starts_at, p_from)) >= point.units)
$$;

GRANT EXECUTE ON FUNCTION luminix.visit_equipment(uuid, uuid, uuid),
  luminix.equipment_usage(uuid, uuid, uuid, timestamptz, timestamptz, uuid),
  luminix.equipment_full(uuid, uuid, uuid, timestamptz, timestamptz, uuid) TO luminix_api;

-- Every way of booking goes through here. Visits already on the agenda keep working: only a new
-- time, a new treatment or bringing one back is checked.
CREATE FUNCTION luminix.check_equipment_capacity() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.status NOT IN ('scheduled', 'confirmed') OR NEW.ends_at <= now() THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('scheduled', 'confirmed') AND OLD.starts_at = NEW.starts_at
      AND OLD.ends_at = NEW.ends_at AND OLD.service_id = NEW.service_id
      AND OLD.client_package_id IS NOT DISTINCT FROM NEW.client_package_id THEN
      RETURN NEW;
    END IF;
  END IF;
  -- Two people asking for the same machine at once: one waits for the other.
  PERFORM pg_advisory_xact_lock(hashtextextended(w.resource_id::text, 0))
    FROM luminix.visit_equipment(NEW.clinic_id, NEW.service_id, NEW.client_package_id) w
   ORDER BY w.resource_id;
  IF luminix.equipment_full(NEW.clinic_id, NEW.service_id, NEW.client_package_id,
    NEW.starts_at, NEW.ends_at, NEW.id) THEN
    RAISE EXCEPTION 'Equipment busy' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.check_equipment_capacity() FROM PUBLIC;
CREATE TRIGGER respect_equipment_capacity BEFORE INSERT OR UPDATE OF starts_at, ends_at,
  service_id, client_package_id, status ON luminix.appointments
  FOR EACH ROW EXECUTE FUNCTION luminix.check_equipment_capacity();
