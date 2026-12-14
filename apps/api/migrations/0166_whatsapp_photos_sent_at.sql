-- The pair of a before/after only joins photos sent close together: the list now says when each
-- one was sent, so a lone photo of an earlier try never pairs with a new one.
DROP FUNCTION luminix.pending_whatsapp_photos(text);
CREATE FUNCTION luminix.pending_whatsapp_photos(p_chat text)
RETURNS TABLE (message_id text, clinic_id uuid, object_key text, sent_at timestamptz)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog AS $$
  SELECT message_id, clinic_id, object_key, sent_at FROM luminix.whatsapp_photos
   WHERE chat = p_chat AND used_at IS NULL AND created_at > now() - interval '15 minutes'
   ORDER BY sent_at, created_at, message_id
   LIMIT 10;
$$;
REVOKE ALL ON FUNCTION luminix.pending_whatsapp_photos(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.pending_whatsapp_photos(text) TO luminix_api;
