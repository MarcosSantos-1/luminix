-- One piece of equipment cannot be rented twice on the same day. Rental dates never change after
-- creation, so checking new rows is enough; rows already duplicated are left for the space to
-- remove. The lock on the equipment serializes two people saving at the same time.
CREATE FUNCTION luminix.check_rental_overlap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM luminix.resources
   WHERE clinic_id = NEW.clinic_id AND id = NEW.resource_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM luminix.resource_rentals
              WHERE clinic_id = NEW.clinic_id AND resource_id = NEW.resource_id
                AND starts_on <= NEW.ends_on AND ends_on >= NEW.starts_on) THEN
    RAISE EXCEPTION 'Equipment already rented' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.check_rental_overlap() FROM PUBLIC;
CREATE TRIGGER check_rental_overlap BEFORE INSERT ON luminix.resource_rentals
  FOR EACH ROW EXECUTE FUNCTION luminix.check_rental_overlap();
