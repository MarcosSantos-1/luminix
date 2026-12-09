-- Página "links": foto redonda do topo (public_showcase.linksAvatar = id de uma foto pública do
-- próprio espaço; '' = logo) e "Acessar Minha área" logo abaixo do agendamento no site novo.
-- A projeção só resolve a foto se ela for do mesmo espaço.

CREATE OR REPLACE FUNCTION luminix.public_clinic_projection(p_clinic uuid, p_preview boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.public_clinic_projection_base(p_clinic, p_preview) || jsonb_build_object(
    'homeService', (SELECT jsonb_build_object('feeCents', p.home_fee_cents, 'days', p.home_days,
        'serviceIds', to_jsonb(ids.list))
      FROM luminix.clinic_profiles p
      CROSS JOIN LATERAL (SELECT luminix.home_service_ids(p_clinic) AS list) ids
     WHERE p.clinic_id = p_clinic AND p.home_service AND cardinality(p.home_days) > 0
       AND cardinality(ids.list) > 0),
    'linksAvatarKey', (SELECT m.large_object_key FROM luminix.clinic_profiles p
      JOIN luminix.media_assets m ON m.clinic_id = p.clinic_id
        AND m.id::text = p.public_showcase->>'linksAvatar'
        AND m.kind = 'public_photo' AND m.status = 'ready'
     WHERE p.clinic_id = p_clinic))
$$;

CREATE OR REPLACE FUNCTION luminix.default_links_site() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT (coalesce(NEW.public_showcase, '{}'::jsonb) ? 'style') THEN
    NEW.public_showcase := coalesce(NEW.public_showcase, '{}'::jsonb) || jsonb_build_object(
      'style', 'links',
      'links', jsonb_build_array(
        jsonb_build_object('kind', 'booking', 'label', 'Agendar avaliação'),
        jsonb_build_object('kind', 'client', 'label', 'Acessar Minha área'),
        jsonb_build_object('kind', 'services', 'label', 'Serviços e valores'),
        jsonb_build_object('kind', 'gallery', 'label', 'Galeria de fotos'),
        jsonb_build_object('kind', 'whatsapp', 'label', 'Falar no WhatsApp'),
        jsonb_build_object('kind', 'instagram', 'label', 'Instagram'),
        jsonb_build_object('kind', 'location', 'label', 'Como chegar')));
  END IF;
  RETURN NEW;
END $$;
