-- A categoria do espaço (a pergunta "Espaço" do cadastro) deixa de ser a imagem de capa:
-- public_showcase.spaceCategory é o que a busca e a área da cliente mostram; heroCategory fica só
-- como capa do site (trocável no editor sem mudar o que o espaço é).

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
     WHERE p.clinic_id = p_clinic),
    'spaceCategory', (SELECT nullif(p.public_showcase->>'spaceCategory', '')
      FROM luminix.clinic_profiles p WHERE p.clinic_id = p_clinic))
$$;


CREATE OR REPLACE FUNCTION luminix.persist_onboarding_category()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_category text := NEW.payload->'clinic'->>'category';
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed'
    AND v_category IN ('cabelo', 'tatuagem', 'barbearia', 'unhas', 'depilacao', 'massoterapia',
      'quiropraxia', 'estetica-avancada', 'estetica-facial', 'estetica-corporal',
      'sobrancelhas', 'cilios', 'piercing') THEN
    UPDATE luminix.clinic_profiles
      SET public_showcase = jsonb_build_object('heroCategory', v_category)
          || public_showcase || jsonb_build_object('spaceCategory', v_category),
        updated_at = now()
      WHERE clinic_id = NEW.clinic_id;
  END IF;
  RETURN NEW;
END $$;

-- Espaços já cadastrados: a categoria que escolheram no cadastro vale como categoria do espaço.
UPDATE luminix.clinic_profiles p
  SET public_showcase = p.public_showcase || jsonb_build_object('spaceCategory', d.category)
  FROM (SELECT clinic_id, payload->'clinic'->>'category' AS category
          FROM luminix.onboarding_drafts WHERE status = 'completed') d
  WHERE d.clinic_id = p.clinic_id
    AND d.category IN ('cabelo', 'tatuagem', 'barbearia', 'unhas', 'depilacao', 'massoterapia',
      'quiropraxia', 'estetica-avancada', 'estetica-facial', 'estetica-corporal',
      'sobrancelhas', 'cilios', 'piercing');
