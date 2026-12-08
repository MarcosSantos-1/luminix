-- Publicar a arte no Instagram do espaço (ADR-053). O acesso concedido pela conta fica cifrado
-- pela API (a chave não está no banco). A publicação é reservada antes de chamar o Instagram para
-- o mesmo pedido nunca sair duas vezes.

CREATE TABLE luminix.instagram_connections (
  clinic_id uuid PRIMARY KEY REFERENCES luminix.clinics(id),
  ig_user_id text NOT NULL CHECK (ig_user_id ~ '^[0-9]{1,32}$'),
  username text NOT NULL CHECK (length(username) BETWEEN 1 AND 60),
  token_cipher text NOT NULL CHECK (length(token_cipher) BETWEEN 20 AND 2000),
  expires_at timestamptz NOT NULL,
  connected_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_id, connected_by) REFERENCES luminix.clinic_memberships(clinic_id, id)
);

CREATE TABLE luminix.instagram_publications (
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  request_key uuid NOT NULL,
  generation_id uuid NOT NULL,
  target text NOT NULL CHECK (target IN ('feed', 'story')),
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'published', 'failed')),
  media_id text CHECK (length(media_id) <= 64),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, request_key),
  FOREIGN KEY (clinic_id, generation_id) REFERENCES luminix.marketing_generations(clinic_id, id),
  FOREIGN KEY (clinic_id, created_by) REFERENCES luminix.clinic_memberships(clinic_id, id)
);
CREATE INDEX instagram_publications_recent
  ON luminix.instagram_publications (clinic_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['instagram_connections', 'instagram_publications'] LOOP
    EXECUTE format('REVOKE ALL ON luminix.%I FROM PUBLIC, luminix_api', t);
    EXECUTE format('GRANT SELECT ON luminix.%I TO luminix_api', t);
    EXECUTE format('ALTER TABLE luminix.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE luminix.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY clinic_scope ON luminix.%I
      USING (clinic_id = luminix.current_clinic_id())
      WITH CHECK (clinic_id = luminix.current_clinic_id())', t);
    EXECUTE format('CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.%I
      FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move()', t);
  END LOOP;
END $$;

CREATE FUNCTION luminix.save_instagram_connection(
  p_clinic uuid, p_user text, p_username text, p_token text, p_expires timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  v_member := luminix.marketing_member(p_clinic);
  INSERT INTO luminix.instagram_connections
    (clinic_id, ig_user_id, username, token_cipher, expires_at, connected_by)
    VALUES (p_clinic, p_user, p_username, p_token, p_expires, v_member)
  ON CONFLICT (clinic_id) DO UPDATE SET ig_user_id = excluded.ig_user_id,
    username = excluded.username, token_cipher = excluded.token_cipher,
    expires_at = excluded.expires_at, connected_by = excluded.connected_by, updated_at = now();
END $$;

CREATE FUNCTION luminix.delete_instagram_connection(p_clinic uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  DELETE FROM luminix.instagram_connections WHERE clinic_id = p_clinic;
END $$;

CREATE FUNCTION luminix.claim_instagram_publication(
  p_clinic uuid, p_key uuid, p_generation uuid, p_target text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  v_member := luminix.marketing_member(p_clinic);
  -- A second tap while the same piece is still going out to the same place is refused too.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_clinic::text || p_generation::text, 0));
  IF EXISTS (SELECT 1 FROM luminix.instagram_publications
              WHERE clinic_id = p_clinic AND generation_id = p_generation AND target = p_target
                AND status = 'sending' AND created_at > now() - interval '3 minutes') THEN
    RETURN false;
  END IF;
  INSERT INTO luminix.instagram_publications
    (clinic_id, request_key, generation_id, target, created_by)
    VALUES (p_clinic, p_key, p_generation, p_target, v_member) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;

CREATE FUNCTION luminix.finish_instagram_publication(
  p_clinic uuid, p_key uuid, p_status text, p_media text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  UPDATE luminix.instagram_publications SET status = p_status, media_id = p_media
    WHERE clinic_id = p_clinic AND request_key = p_key AND status = 'sending';
END $$;

REVOKE ALL ON FUNCTION luminix.save_instagram_connection(uuid, text, text, text, timestamptz),
  luminix.delete_instagram_connection(uuid),
  luminix.claim_instagram_publication(uuid, uuid, uuid, text),
  luminix.finish_instagram_publication(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_instagram_connection(uuid, text, text, text, timestamptz),
  luminix.delete_instagram_connection(uuid),
  luminix.claim_instagram_publication(uuid, uuid, uuid, text),
  luminix.finish_instagram_publication(uuid, uuid, text, text) TO luminix_api;
