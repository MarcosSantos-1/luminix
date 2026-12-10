-- A banner can be set aside by hand: rejected while waiting for approval, or archived after being
-- taken off the app. It never shows to clients and can be brought back (as "off the app").
ALTER TABLE luminix.marketing_app_banners ADD COLUMN archived_at timestamptz;

CREATE FUNCTION luminix.archive_marketing_app_banner(p_clinic uuid, p_generation uuid, p_archived boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  -- A 2:1 art made outside a rental becomes a banner the first time it is decided.
  INSERT INTO luminix.marketing_app_banners (generation_id, clinic_id, expires_on)
    SELECT g.id, g.clinic_id, nullif(c.brief->>'expiresOn', '')::date
      FROM luminix.marketing_generations g
      JOIN luminix.marketing_campaigns c ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
     WHERE g.clinic_id = p_clinic AND g.id = p_generation AND g.format = 'banner'
  ON CONFLICT (generation_id) DO NOTHING;
  UPDATE luminix.marketing_app_banners
     SET archived_at = CASE WHEN p_archived THEN now() END, status = 'removed', decided_at = now()
   WHERE clinic_id = p_clinic AND generation_id = p_generation;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.archive_marketing_app_banner(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.archive_marketing_app_banner(uuid, uuid, boolean) TO luminix_api;
