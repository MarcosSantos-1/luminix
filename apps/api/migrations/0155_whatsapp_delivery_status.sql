-- "Aceita" pela Meta não é "entregue": o que o webhook informa de cada mensagem fica gravado.
ALTER TABLE luminix.whatsapp_dispatches
  ADD COLUMN provider_id text CHECK (length(provider_id) <= 200),
  ADD COLUMN status text CHECK (status IN ('sent', 'delivered', 'read', 'failed')),
  ADD COLUMN error_code integer,
  ADD COLUMN status_at timestamptz;
CREATE INDEX whatsapp_dispatches_provider ON luminix.whatsapp_dispatches (provider_id)
  WHERE provider_id IS NOT NULL;

CREATE FUNCTION luminix.note_whatsapp_message(p_reference text, p_provider_id text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE luminix.whatsapp_dispatches SET provider_id = p_provider_id WHERE reference = p_reference
$$;

-- Webhooks arrive out of order: a message never goes back from "read" to "delivered".
CREATE FUNCTION luminix.note_whatsapp_status(p_provider_id text, p_status text, p_code integer)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE luminix.whatsapp_dispatches
     SET status = p_status, error_code = nullif(p_code, 0), status_at = now()
   WHERE provider_id = p_provider_id AND p_status IN ('sent', 'delivered', 'read', 'failed')
     AND (status IS NULL OR p_status = 'failed'
       OR array_position(ARRAY['sent', 'delivered', 'read'], p_status)
          > array_position(ARRAY['sent', 'delivered', 'read'], status))
$$;
REVOKE ALL ON FUNCTION luminix.note_whatsapp_message(text, text),
  luminix.note_whatsapp_status(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.note_whatsapp_message(text, text),
  luminix.note_whatsapp_status(text, text, integer) TO luminix_api;
