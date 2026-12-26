-- Avisos da Kommite na tela de início do gestor: a lista passa a valer só para o espaço da sessão
-- e cada pessoa pode dispensar um aviso. A dispensa é da pessoa (identidade), não do espaço: quem
-- cuida de dois espaços fecha um aviso geral uma vez só.

CREATE TABLE luminix.platform_announcement_dismissals (
  -- Apagar o aviso no painel leva junto as dispensas dele.
  announcement_id uuid NOT NULL REFERENCES luminix.platform_announcements(id) ON DELETE CASCADE,
  identity_id uuid NOT NULL REFERENCES luminix.identities(id) ON DELETE CASCADE,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, identity_id)
);
-- Como as outras tabelas do painel (0159): RLS sem política, só as funções abaixo leem e escrevem.
REVOKE ALL ON luminix.platform_announcement_dismissals FROM PUBLIC, luminix_api;
ALTER TABLE luminix.platform_announcement_dismissals ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.platform_announcement_dismissals FORCE ROW LEVEL SECURITY;

-- No ar agora, para todos ou para o espaço da transação, sem os que a pessoa já dispensou.
-- Um aviso reagendado (início depois da dispensa) volta a aparecer.
CREATE OR REPLACE FUNCTION luminix.clinic_announcements(p_clinic uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body,
    'tone', a.tone, 'kind', a.kind, 'ctaLabel', a.cta_label, 'ctaUrl', a.cta_url)
    ORDER BY a.starts_at DESC, a.id), '[]'::jsonb)
    FROM luminix.platform_announcements a
   WHERE p_clinic = luminix.current_clinic_id()
     AND a.active AND a.starts_at <= now() AND (a.ends_at IS NULL OR a.ends_at > now())
     AND (a.clinic_id IS NULL OR a.clinic_id = p_clinic)
     AND NOT EXISTS (SELECT 1 FROM luminix.platform_announcement_dismissals d
       WHERE d.announcement_id = a.id AND d.dismissed_at >= a.starts_at
         AND d.identity_id = nullif(current_setting('luminix.identity_id', true), '')::uuid)
$$;

-- Só dispensa um aviso que já foi ao ar para este espaço; o de outro espaço responde "não existe".
CREATE FUNCTION luminix.dismiss_clinic_announcement(p_clinic uuid, p_announcement uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_identity uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT s.identity_id INTO v_identity FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, NULL) s;
  PERFORM 1 FROM luminix.platform_announcements a
    WHERE a.id = p_announcement AND a.starts_at <= now()
      AND (a.clinic_id IS NULL OR a.clinic_id = p_clinic);
  IF NOT FOUND THEN RAISE EXCEPTION 'Announcement not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO luminix.platform_announcement_dismissals (announcement_id, identity_id)
  VALUES (p_announcement, v_identity)
  ON CONFLICT (announcement_id, identity_id) DO UPDATE SET dismissed_at = now();
END $$;
REVOKE ALL ON FUNCTION luminix.dismiss_clinic_announcement(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.dismiss_clinic_announcement(uuid, uuid) TO luminix_api;
