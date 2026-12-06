-- Banner 2:1 do app gerado ao liberar uma locação (ADR-048). Nasce aguardando aprovação; só o
-- aprovado, com a locação ainda liberada e não encerrada, aparece para as clientes.

CREATE TABLE luminix.marketing_app_banners (
  generation_id uuid PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  -- No foreign key: removing a rental must keep working, and it just hides the banner.
  rental_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'removed')),
  public_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  CHECK (status <> 'approved' OR public_key IS NOT NULL),
  FOREIGN KEY (clinic_id, generation_id) REFERENCES luminix.marketing_generations(clinic_id, id)
);
CREATE INDEX marketing_app_banners_rental ON luminix.marketing_app_banners (clinic_id, rental_id);

ALTER TABLE luminix.marketing_app_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.marketing_app_banners FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.marketing_app_banners
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.marketing_app_banners
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();
REVOKE ALL ON luminix.marketing_app_banners FROM PUBLIC;
GRANT SELECT ON luminix.marketing_app_banners TO luminix_api;

CREATE FUNCTION luminix.link_marketing_app_banner(p_clinic uuid, p_generation uuid, p_rental uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  PERFORM 1 FROM luminix.resource_rentals WHERE clinic_id = p_clinic AND id = p_rental;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO luminix.marketing_app_banners (generation_id, clinic_id, rental_id)
    VALUES (p_generation, p_clinic, p_rental)
  ON CONFLICT (generation_id) DO NOTHING;
END $$;

-- Approving shows it to clients and takes down any other banner of the same rental.
CREATE FUNCTION luminix.decide_marketing_app_banner(
  p_clinic uuid, p_generation uuid, p_status text, p_key text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_rental uuid;
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  IF p_status NOT IN ('approved', 'removed') THEN
    RAISE EXCEPTION 'Invalid banner' USING ERRCODE = '22023';
  END IF;
  IF p_status = 'approved' THEN
    PERFORM 1 FROM luminix.marketing_generations
     WHERE clinic_id = p_clinic AND id = p_generation AND status IN ('ready', 'attention');
    IF NOT FOUND THEN RAISE EXCEPTION 'Banner not ready' USING ERRCODE = '55000'; END IF;
  END IF;
  UPDATE luminix.marketing_app_banners SET status = p_status,
    public_key = CASE WHEN p_status = 'approved' THEN p_key ELSE public_key END, decided_at = now()
   WHERE clinic_id = p_clinic AND generation_id = p_generation
  RETURNING rental_id INTO v_rental;
  IF v_rental IS NULL THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  IF p_status = 'approved' THEN
    UPDATE luminix.marketing_app_banners SET status = 'removed', decided_at = now()
     WHERE clinic_id = p_clinic AND rental_id = v_rental AND generation_id <> p_generation
       AND status = 'approved';
  END IF;
END $$;

-- What clients may see for a published space: image key and a service to book.
CREATE FUNCTION luminix.public_app_banners(p_slug text)
RETURNS TABLE (banner_id uuid, image_key text, title text, service_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_clinic uuid; v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  IF luminix.read_public_clinic(p_slug) IS NULL THEN RETURN; END IF;
  SELECT c.id INTO v_clinic FROM luminix.clinics c WHERE c.slug = p_slug;
  IF v_clinic IS NULL THEN RETURN; END IF;
  PERFORM set_config('luminix.clinic_id', v_clinic::text, true);
  RETURN QUERY
    SELECT b.generation_id, b.public_key, e.name::text,
           (SELECT s.id FROM luminix.service_resources sr
              JOIN luminix.services s ON s.clinic_id = sr.clinic_id AND s.id = sr.service_id
             WHERE sr.clinic_id = v_clinic AND sr.resource_id = e.id AND s.status = 'active'
             ORDER BY s.name LIMIT 1)
      FROM luminix.marketing_app_banners b
      JOIN luminix.resource_rentals r ON r.clinic_id = b.clinic_id AND r.id = b.rental_id
      JOIN luminix.resources e ON e.clinic_id = r.clinic_id AND e.id = r.resource_id
     WHERE b.clinic_id = v_clinic AND b.status = 'approved' AND r.available
       AND r.ends_on >= luminix.clinic_today()
     ORDER BY r.starts_on, b.decided_at DESC
     LIMIT 4;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'link_marketing_app_banner(uuid, uuid, uuid)',
    'decide_marketing_app_banner(uuid, uuid, text, text)',
    'public_app_banners(text)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION luminix.' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION luminix.' || f || ' TO luminix_api';
  END LOOP;
END $$;
