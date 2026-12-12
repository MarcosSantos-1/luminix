-- Categoria e público padrão, perguntados no cadastro, passam a ser editáveis no painel.
CREATE FUNCTION luminix.save_space_identity(p_clinic uuid, p_category text, p_audience text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR (p_category IS NOT NULL AND p_category NOT IN ('', 'cabelo', 'barbearia', 'unhas',
      'depilacao', 'massoterapia', 'quiropraxia', 'estetica-avancada', 'estetica-facial',
      'estetica-corporal', 'sobrancelhas', 'cilios', 'tatuagem', 'piercing'))
    OR (p_audience IS NOT NULL AND p_audience NOT IN ('all', 'women', 'men')) THEN
    RAISE EXCEPTION 'Invalid profile' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  UPDATE luminix.clinic_profiles
     SET default_audience = coalesce(p_audience, default_audience),
         public_showcase = CASE WHEN p_category IS NULL THEN public_showcase
           ELSE public_showcase || jsonb_build_object('spaceCategory', p_category) END,
         updated_at = now()
   WHERE clinic_id = p_clinic;
END $$;
REVOKE ALL ON FUNCTION luminix.save_space_identity(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_space_identity(uuid, text, text) TO luminix_api;
