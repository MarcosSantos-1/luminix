-- O site criado no cadastro nasce só com os botões: sem destaques e sem galeria. Quem quiser liga
-- no editor. Vale para espaços novos; os sites que já existem continuam como estão.
CREATE OR REPLACE FUNCTION luminix.default_links_site() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT (coalesce(NEW.public_showcase, '{}'::jsonb) ? 'style') THEN
    NEW.public_showcase := coalesce(NEW.public_showcase, '{}'::jsonb) || jsonb_build_object(
      'style', 'links',
      'layout', jsonb_build_object('linksFeatured', false, 'linksGallery', false),
      'links', jsonb_build_array(
        jsonb_build_object('kind', 'booking', 'label', 'Agendar avaliação'),
        jsonb_build_object('kind', 'client', 'label', 'Acessar Minha área'),
        jsonb_build_object('kind', 'services', 'label', 'Serviços e valores'),
        jsonb_build_object('kind', 'whatsapp', 'label', 'Falar no WhatsApp'),
        jsonb_build_object('kind', 'instagram', 'label', 'Instagram'),
        jsonb_build_object('kind', 'facebook', 'label', 'Facebook'),
        jsonb_build_object('kind', 'website', 'label', 'Site'),
        jsonb_build_object('kind', 'location', 'label', 'Como chegar')));
  END IF;
  RETURN NEW;
END $$;
