-- Marketing: banners sem locação também podem ir ao app, banners vencidos são arquivados e a dona
-- pode excluir uma arte (ela some das telas; o histórico de custo permanece).
ALTER TABLE luminix.marketing_app_banners ALTER COLUMN rental_id DROP NOT NULL;
ALTER TABLE luminix.marketing_app_banners ADD COLUMN expires_on date;
ALTER TABLE luminix.marketing_generations ADD COLUMN hidden_at timestamptz;

CREATE OR REPLACE FUNCTION luminix.decide_marketing_app_banner(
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
     WHERE clinic_id = p_clinic AND id = p_generation AND status IN ('ready', 'attention')
       AND hidden_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Banner not ready' USING ERRCODE = '55000'; END IF;
  END IF;
  -- A 2:1 art made outside a rental becomes a banner the first time it is decided.
  INSERT INTO luminix.marketing_app_banners (generation_id, clinic_id, expires_on)
    SELECT g.id, g.clinic_id, nullif(c.brief->>'expiresOn', '')::date
      FROM luminix.marketing_generations g
      JOIN luminix.marketing_campaigns c ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
     WHERE g.clinic_id = p_clinic AND g.id = p_generation AND g.format = 'banner'
  ON CONFLICT (generation_id) DO NOTHING;
  UPDATE luminix.marketing_app_banners SET status = p_status,
    public_key = CASE WHEN p_status = 'approved' THEN p_key ELSE public_key END, decided_at = now()
   WHERE clinic_id = p_clinic AND generation_id = p_generation
  RETURNING rental_id INTO v_rental;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  IF p_status = 'approved' AND v_rental IS NOT NULL THEN
    UPDATE luminix.marketing_app_banners SET status = 'removed', decided_at = now()
     WHERE clinic_id = p_clinic AND rental_id = v_rental AND generation_id <> p_generation
       AND status = 'approved';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION luminix.public_app_banners(p_slug text)
RETURNS TABLE (banner_id uuid, image_key text, title text, service_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_clinic uuid; v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  IF luminix.read_public_clinic(p_slug) IS NULL THEN RETURN; END IF;
  SELECT c.id INTO v_clinic FROM luminix.clinics c WHERE c.slug = p_slug;
  IF v_clinic IS NULL THEN RETURN; END IF;
  PERFORM set_config('luminix.clinic_id', v_clinic::text, true);
  RETURN QUERY
    SELECT b.generation_id, b.public_key, coalesce(e.name::text, c.title::text),
           (SELECT s.id FROM luminix.service_resources sr
              JOIN luminix.services s ON s.clinic_id = sr.clinic_id AND s.id = sr.service_id
             WHERE sr.clinic_id = v_clinic AND sr.resource_id = e.id AND s.status = 'active'
             ORDER BY s.name LIMIT 1)
      FROM luminix.marketing_app_banners b
      JOIN luminix.marketing_generations g
        ON g.clinic_id = b.clinic_id AND g.id = b.generation_id
      JOIN luminix.marketing_campaigns c ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
      LEFT JOIN luminix.resource_rentals r ON r.clinic_id = b.clinic_id AND r.id = b.rental_id
      LEFT JOIN luminix.resources e ON e.clinic_id = r.clinic_id AND e.id = r.resource_id
     WHERE b.clinic_id = v_clinic AND b.status = 'approved' AND g.hidden_at IS NULL
       AND (b.rental_id IS NULL OR (r.available AND r.ends_on >= luminix.clinic_today()))
       AND (b.expires_on IS NULL OR b.expires_on >= luminix.clinic_today())
     ORDER BY r.starts_on NULLS LAST, b.decided_at DESC
     LIMIT 8;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;

CREATE FUNCTION luminix.hide_marketing_generation(p_clinic uuid, p_generation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_creative uuid;
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  UPDATE luminix.marketing_generations SET hidden_at = now()
   WHERE clinic_id = p_clinic AND id = p_generation AND hidden_at IS NULL
  RETURNING creative_id INTO v_creative;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  UPDATE luminix.marketing_app_banners SET status = 'removed', decided_at = now()
   WHERE clinic_id = p_clinic AND generation_id = p_generation;
  UPDATE luminix.marketing_creatives SET status = 'archived', updated_at = now()
   WHERE clinic_id = p_clinic AND id = v_creative;
END $$;
REVOKE ALL ON FUNCTION luminix.hide_marketing_generation(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.hide_marketing_generation(uuid, uuid) TO luminix_api;
