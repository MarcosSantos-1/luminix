-- Short memory of the support conversation (Luminix number <-> space owners), shared by every API
-- machine: the webhook may land on any of them. Opaque chat key (hash), no phone. Turns older than
-- 6 hours are gone: it is context for the next answer, not a history of the conversation.
CREATE TABLE luminix.whatsapp_support_turns (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chat text NOT NULL CHECK (chat ~ '^[0-9a-f]{64}$'),
  role text NOT NULL CHECK (role IN ('person', 'support')),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX whatsapp_support_turns_chat ON luminix.whatsapp_support_turns (chat, created_at);
CREATE INDEX whatsapp_support_turns_age ON luminix.whatsapp_support_turns (created_at);
ALTER TABLE luminix.whatsapp_support_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.whatsapp_support_turns FORCE ROW LEVEL SECURITY;
CREATE POLICY support_turns_owner ON luminix.whatsapp_support_turns TO CURRENT_USER
  USING (true) WITH CHECK (true);
REVOKE ALL ON luminix.whatsapp_support_turns FROM PUBLIC, luminix_api;

CREATE FUNCTION luminix.add_whatsapp_support_turn(p_chat text, p_role text, p_body text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  DELETE FROM luminix.whatsapp_support_turns WHERE created_at < now() - interval '6 hours';
  INSERT INTO luminix.whatsapp_support_turns (chat, role, body)
  VALUES (p_chat, p_role, left(p_body, 2000));
$$;

-- The last turns of the last 6 hours, oldest first, and how many the person sent in the last hour
-- (the cap that hands the conversation to the team).
CREATE FUNCTION luminix.whatsapp_support_context(p_chat text)
RETURNS TABLE (role text, body text, sent_last_hour integer)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog AS $$
  SELECT t.role, t.body,
         (SELECT count(*)::integer FROM luminix.whatsapp_support_turns h
           WHERE h.chat = p_chat AND h.role = 'person' AND h.created_at > now() - interval '1 hour')
    FROM (SELECT role, body, created_at FROM luminix.whatsapp_support_turns
           WHERE chat = p_chat AND created_at > now() - interval '6 hours'
           ORDER BY created_at DESC, id DESC LIMIT 12) t
   ORDER BY t.created_at;
$$;

REVOKE ALL ON FUNCTION luminix.add_whatsapp_support_turn(text, text, text),
  luminix.whatsapp_support_context(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.add_whatsapp_support_turn(text, text, text),
  luminix.whatsapp_support_context(text) TO luminix_api;
