-- O site criado no fim do cadastro (onboarding) nasce no formato Links: botões em ordem, sem
-- exigir fotos de cara. O dono troca de formato no editor quando quiser. Só vale para espaços
-- novos (perfil inserido sem formato escolhido); os sites existentes continuam como estão.

CREATE FUNCTION luminix.default_links_site() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT (coalesce(NEW.public_showcase, '{}'::jsonb) ? 'style') THEN
    NEW.public_showcase := coalesce(NEW.public_showcase, '{}'::jsonb) || jsonb_build_object(
      'style', 'links',
      'links', jsonb_build_array(
        jsonb_build_object('kind', 'booking', 'label', 'Agendar avaliação'),
        jsonb_build_object('kind', 'services', 'label', 'Serviços e valores'),
        jsonb_build_object('kind', 'gallery', 'label', 'Galeria de fotos'),
        jsonb_build_object('kind', 'whatsapp', 'label', 'Falar no WhatsApp'),
        jsonb_build_object('kind', 'instagram', 'label', 'Instagram'),
        jsonb_build_object('kind', 'location', 'label', 'Como chegar')));
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.default_links_site() FROM PUBLIC;

CREATE TRIGGER default_links_site BEFORE INSERT ON luminix.clinic_profiles
  FOR EACH ROW EXECUTE FUNCTION luminix.default_links_site();
