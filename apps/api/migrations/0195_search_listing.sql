-- Sites dos espaços no Google (ADR-021). Aditivo: uma opção por espaço, ligada por padrão, e as
-- funções que a usam. Nada muda no que a página mostra; muda só se os buscadores podem listá-la.
ALTER TABLE luminix.clinic_profiles
  ADD COLUMN search_listed boolean NOT NULL DEFAULT true;

CREATE FUNCTION luminix.set_clinic_search_listing(p_clinic uuid, p_listed boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_listed IS NULL THEN
    RAISE EXCEPTION 'Invalid publication' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  UPDATE luminix.clinic_profiles SET search_listed = p_listed, updated_at = now()
    WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile unavailable' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_clinic_search_listing(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_clinic_search_listing(uuid, boolean) TO luminix_api;

-- Endereços que podem aparecer na busca: espaço ativo, site no ar, opção ligada e pelo menos 3
-- serviços ativos (página quase vazia não entra). p_slug nulo lista todos, até o limite de um
-- sitemap; com p_slug responde só por aquele. Uma única regra para a página e para o sitemap.
CREATE FUNCTION luminix.searchable_clinic_slugs(p_slug text DEFAULT NULL)
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.slug
  FROM luminix.clinics c
  JOIN luminix.clinic_profiles p
    ON p.clinic_id = c.id AND p.public_enabled AND p.search_listed
  WHERE c.status = 'active'
    AND (p_slug IS NULL OR c.slug = p_slug)
    AND (SELECT count(*) FROM (
           SELECT 1 FROM luminix.services s
           WHERE s.clinic_id = c.id AND s.status = 'active' LIMIT 3) enough) = 3
  ORDER BY c.slug
  LIMIT 45000
$$;
REVOKE ALL ON FUNCTION luminix.searchable_clinic_slugs(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.searchable_clinic_slugs(text) TO luminix_api;
