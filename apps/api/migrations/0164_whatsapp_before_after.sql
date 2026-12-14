-- Photos the space owner sends to the support number for a before/after montage (ADR-051). One row
-- per photo, so two photos sent together (two webhooks on two machines) never overwrite each other.
-- Opaque chat key (hash), no phone. The files live in the private bucket under the space's prefix;
-- rows older than a day are gone (the files were removed after the montage).
CREATE TABLE luminix.whatsapp_photos (
  chat text NOT NULL CHECK (chat ~ '^[0-9a-f]{64}$'),
  message_id text NOT NULL CHECK (length(message_id) BETWEEN 1 AND 200),
  clinic_id uuid NOT NULL REFERENCES luminix.clinics (id) ON DELETE CASCADE,
  object_key text NOT NULL CHECK (length(object_key) BETWEEN 1 AND 300),
  sent_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat, message_id)
);
CREATE INDEX whatsapp_photos_age ON luminix.whatsapp_photos (created_at);
ALTER TABLE luminix.whatsapp_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.whatsapp_photos FORCE ROW LEVEL SECURITY;
CREATE POLICY whatsapp_photos_owner ON luminix.whatsapp_photos TO CURRENT_USER
  USING (true) WITH CHECK (true);
REVOKE ALL ON luminix.whatsapp_photos FROM PUBLIC, luminix_api;

CREATE FUNCTION luminix.add_whatsapp_photo(
  p_chat text, p_message text, p_clinic uuid, p_key text, p_sent timestamptz
)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  DELETE FROM luminix.whatsapp_photos WHERE created_at < now() - interval '1 day';
  INSERT INTO luminix.whatsapp_photos (chat, message_id, clinic_id, object_key, sent_at)
  VALUES (p_chat, p_message, p_clinic, p_key, p_sent)
  ON CONFLICT (chat, message_id) DO NOTHING;
$$;

-- Photos of the last 15 minutes still waiting for a montage, in the order they were sent.
CREATE FUNCTION luminix.pending_whatsapp_photos(p_chat text)
RETURNS TABLE (message_id text, clinic_id uuid, object_key text)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog AS $$
  SELECT message_id, clinic_id, object_key FROM luminix.whatsapp_photos
   WHERE chat = p_chat AND used_at IS NULL AND created_at > now() - interval '15 minutes'
   ORDER BY sent_at, created_at, message_id
   LIMIT 10;
$$;

CREATE FUNCTION luminix.use_whatsapp_photos(p_chat text, p_messages text[])
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE luminix.whatsapp_photos SET used_at = now()
   WHERE chat = p_chat AND message_id = ANY(p_messages) AND used_at IS NULL;
$$;

REVOKE ALL ON FUNCTION luminix.add_whatsapp_photo(text, text, uuid, text, timestamptz),
  luminix.pending_whatsapp_photos(text), luminix.use_whatsapp_photos(text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.add_whatsapp_photo(text, text, uuid, text, timestamptz),
  luminix.pending_whatsapp_photos(text), luminix.use_whatsapp_photos(text, text[]) TO luminix_api;
