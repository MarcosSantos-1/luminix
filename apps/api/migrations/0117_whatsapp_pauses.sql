-- Support chats where a person took over. Opaque keys: no phones or message bodies.
CREATE TABLE luminix.whatsapp_pauses (
  chat text PRIMARY KEY CHECK (chat ~ '^[0-9a-f]{64}$'),
  paused_until timestamptz NOT NULL
);
ALTER TABLE luminix.whatsapp_pauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.whatsapp_pauses FORCE ROW LEVEL SECURITY;
CREATE POLICY pause_owner ON luminix.whatsapp_pauses TO CURRENT_USER USING (true) WITH CHECK (true);
REVOKE ALL ON luminix.whatsapp_pauses FROM PUBLIC, luminix_api;
CREATE FUNCTION luminix.pause_whatsapp_chat(p_chat text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO luminix.whatsapp_pauses(chat, paused_until) VALUES (p_chat, now() + interval '12 hours')
  ON CONFLICT (chat) DO UPDATE SET paused_until = excluded.paused_until
$$;
CREATE FUNCTION luminix.whatsapp_chat_paused(p_chat text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM luminix.whatsapp_pauses WHERE chat = p_chat AND paused_until > now())
$$;
REVOKE ALL ON FUNCTION luminix.pause_whatsapp_chat(text), luminix.whatsapp_chat_paused(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.pause_whatsapp_chat(text), luminix.whatsapp_chat_paused(text) TO luminix_api;
