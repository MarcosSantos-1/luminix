-- Marketing: memória da marca e biblioteca de criativos.
-- 1. marketing_brand: uma linha por espaço com o que a IA (e a equipe) precisa saber para criar
--    no estilo do espaço: tom de voz, público, palavras que usa/evita, hashtags fixas, serviços em
--    destaque, regras e variáveis livres (chave → valor). Logo e cores vêm da vitrine do espaço.
-- 2. marketing_creatives: cada peça (arte, carrossel, vídeo, texto ou story) com legenda,
--    hashtags, prompt usado para gerar a arte, variáveis da geração e a situação. Pode apontar
--    para uma foto do acervo e para um post do calendário. `source` diz se veio da equipe ou da IA.
-- Leitura acompanha a página de Marketing (client:read); escrita exige marketing:manage,
-- checado de novo nas funções SECURITY DEFINER.

CREATE TABLE luminix.marketing_brand (
  clinic_id uuid PRIMARY KEY REFERENCES luminix.clinics(id),
  voice text NOT NULL DEFAULT '' CHECK (length(voice) <= 500),
  audience text NOT NULL DEFAULT '' CHECK (length(audience) <= 500),
  words_use text[] NOT NULL DEFAULT '{}' CHECK (cardinality(words_use) <= 30),
  words_avoid text[] NOT NULL DEFAULT '{}' CHECK (cardinality(words_avoid) <= 30),
  hashtags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(hashtags) <= 30),
  highlights text[] NOT NULL DEFAULT '{}' CHECK (cardinality(highlights) <= 12),
  rules text NOT NULL DEFAULT '' CHECK (length(rules) <= 1000),
  variables jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(variables) = 'object'),
  updated_by_membership_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_id, updated_by_membership_id)
    REFERENCES luminix.clinic_memberships(clinic_id, id)
);

ALTER TABLE luminix.marketing_brand ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.marketing_brand FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.marketing_brand
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.marketing_brand
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON luminix.marketing_brand
  FOR EACH ROW EXECUTE FUNCTION luminix.audit_change();
REVOKE ALL ON luminix.marketing_brand FROM PUBLIC;
GRANT SELECT ON luminix.marketing_brand TO luminix_api;

CREATE TABLE luminix.marketing_creatives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  kind text NOT NULL DEFAULT 'image'
    CHECK (kind IN ('image', 'carousel', 'video', 'story', 'text')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'published', 'archived')),
  caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 2200),
  hashtags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(hashtags) <= 30),
  prompt text NOT NULL DEFAULT '' CHECK (length(prompt) <= 4000),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  variables jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(variables) = 'object'),
  media_item_id uuid,
  post_id uuid,
  created_by_membership_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id),
  FOREIGN KEY (clinic_id, media_item_id) REFERENCES luminix.media_items(clinic_id, id),
  FOREIGN KEY (clinic_id, post_id) REFERENCES luminix.marketing_posts(clinic_id, id)
    ON DELETE SET NULL (post_id),
  FOREIGN KEY (clinic_id, created_by_membership_id)
    REFERENCES luminix.clinic_memberships(clinic_id, id)
);
CREATE INDEX marketing_creatives_recent ON luminix.marketing_creatives (clinic_id, updated_at DESC);
CREATE INDEX marketing_creatives_post ON luminix.marketing_creatives (clinic_id, post_id)
  WHERE post_id IS NOT NULL;

ALTER TABLE luminix.marketing_creatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.marketing_creatives FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.marketing_creatives
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.marketing_creatives
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON luminix.marketing_creatives
  FOR EACH ROW EXECUTE FUNCTION luminix.audit_change();
REVOKE ALL ON luminix.marketing_creatives FROM PUBLIC;
GRANT SELECT ON luminix.marketing_creatives TO luminix_api;

-- Lista de textos curtos vinda do JSON: sem vazios nem repetidos, cada um com até p_max letras.
CREATE FUNCTION luminix.marketing_text_list(p_value jsonb, p_limit integer, p_max integer)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
DECLARE v_list text[];
BEGIN
  IF p_value IS NULL OR p_value = 'null'::jsonb THEN RETURN '{}'; END IF;
  IF jsonb_typeof(p_value) <> 'array' THEN
    RAISE EXCEPTION 'Invalid list' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(array_agg(item ORDER BY first_at), '{}') INTO v_list FROM (
    SELECT btrim(value) AS item, min(ordinality) AS first_at
      FROM jsonb_array_elements_text(p_value) WITH ORDINALITY
     WHERE btrim(value) <> ''
     GROUP BY btrim(value)
  ) items;
  IF cardinality(v_list) > p_limit
    OR EXISTS (SELECT 1 FROM unnest(v_list) AS t(item) WHERE length(item) > p_max) THEN
    RAISE EXCEPTION 'Invalid list' USING ERRCODE = '22023';
  END IF;
  RETURN v_list;
END $$;
REVOKE ALL ON FUNCTION luminix.marketing_text_list(jsonb, integer, integer) FROM PUBLIC;

-- Variáveis (chave → texto): até 40, chave com até 40 letras e valor com até 500.
CREATE FUNCTION luminix.marketing_variables(p_value jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog AS $$
BEGIN
  IF p_value IS NULL OR p_value = 'null'::jsonb THEN RETURN '{}'::jsonb; END IF;
  IF jsonb_typeof(p_value) <> 'object'
    OR (SELECT count(*) FROM jsonb_object_keys(p_value)) > 40
    OR EXISTS (
      SELECT 1 FROM jsonb_each(p_value)
       WHERE length(btrim(key)) NOT BETWEEN 1 AND 40
          OR jsonb_typeof(value) <> 'string'
          OR length(value #>> '{}') > 500
    ) THEN
    RAISE EXCEPTION 'Invalid variables' USING ERRCODE = '22023';
  END IF;
  RETURN p_value;
END $$;
REVOKE ALL ON FUNCTION luminix.marketing_variables(jsonb) FROM PUBLIC;

CREATE FUNCTION luminix.save_marketing_brand(p_clinic uuid, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid brand' USING ERRCODE = '22023';
  END IF;
  SELECT a.membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'marketing:manage') a;
  INSERT INTO luminix.marketing_brand (clinic_id, voice, audience, words_use, words_avoid,
      hashtags, highlights, rules, variables, updated_by_membership_id)
    VALUES (p_clinic, coalesce(btrim(p_data->>'voice'), ''), coalesce(btrim(p_data->>'audience'), ''),
      luminix.marketing_text_list(p_data->'wordsUse', 30, 60),
      luminix.marketing_text_list(p_data->'wordsAvoid', 30, 60),
      luminix.marketing_text_list(p_data->'hashtags', 30, 60),
      luminix.marketing_text_list(p_data->'highlights', 12, 120),
      coalesce(btrim(p_data->>'rules'), ''),
      luminix.marketing_variables(p_data->'variables'), v_member)
  ON CONFLICT (clinic_id) DO UPDATE SET voice = EXCLUDED.voice, audience = EXCLUDED.audience,
      words_use = EXCLUDED.words_use, words_avoid = EXCLUDED.words_avoid,
      hashtags = EXCLUDED.hashtags, highlights = EXCLUDED.highlights, rules = EXCLUDED.rules,
      variables = EXCLUDED.variables, updated_by_membership_id = EXCLUDED.updated_by_membership_id,
      updated_at = now();
END $$;
REVOKE ALL ON FUNCTION luminix.save_marketing_brand(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_marketing_brand(uuid, jsonb) TO luminix_api;

-- Create or update a creative. p_delete removes it.
CREATE FUNCTION luminix.save_marketing_creative(
  p_clinic uuid, p_creative uuid, p_data jsonb, p_delete boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_id uuid; v_media uuid; v_post uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_creative IS NULL THEN
    RAISE EXCEPTION 'Invalid creative' USING ERRCODE = '22023';
  END IF;
  SELECT a.membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'marketing:manage') a;
  IF p_delete THEN
    DELETE FROM luminix.marketing_creatives WHERE clinic_id = p_clinic AND id = p_creative;
    RETURN p_creative;
  END IF;
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid creative' USING ERRCODE = '22023';
  END IF;
  v_media := nullif(p_data->>'mediaItemId', '')::uuid;
  IF v_media IS NOT NULL THEN
    PERFORM 1 FROM luminix.media_items WHERE clinic_id = p_clinic AND id = v_media AND status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid media' USING ERRCODE = '22023'; END IF;
  END IF;
  v_post := nullif(p_data->>'postId', '')::uuid;
  IF v_post IS NOT NULL THEN
    PERFORM 1 FROM luminix.marketing_posts WHERE clinic_id = p_clinic AND id = v_post;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid post' USING ERRCODE = '22023'; END IF;
  END IF;
  INSERT INTO luminix.marketing_creatives (id, clinic_id, title, kind, source, status, caption,
      hashtags, prompt, notes, variables, media_item_id, post_id, created_by_membership_id)
    VALUES (p_creative, p_clinic, btrim(p_data->>'title'), coalesce(p_data->>'kind', 'image'),
      coalesce(p_data->>'source', 'manual'), coalesce(p_data->>'status', 'draft'),
      coalesce(p_data->>'caption', ''), luminix.marketing_text_list(p_data->'hashtags', 30, 60),
      coalesce(p_data->>'prompt', ''), coalesce(p_data->>'notes', ''),
      luminix.marketing_variables(p_data->'variables'), v_media, v_post, v_member)
  ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, kind = EXCLUDED.kind,
      status = EXCLUDED.status, caption = EXCLUDED.caption, hashtags = EXCLUDED.hashtags,
      prompt = EXCLUDED.prompt, notes = EXCLUDED.notes, variables = EXCLUDED.variables,
      media_item_id = EXCLUDED.media_item_id, post_id = EXCLUDED.post_id, updated_at = now()
    WHERE luminix.marketing_creatives.clinic_id = p_clinic
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Invalid creative' USING ERRCODE = '22023'; END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION luminix.save_marketing_creative(uuid, uuid, jsonb, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_marketing_creative(uuid, uuid, jsonb, boolean) TO luminix_api;
