-- Opaque, provider-neutral delivery keys. No contacts, tenant IDs or message bodies.
CREATE TABLE luminix.whatsapp_dispatches (
  reference text PRIMARY KEY CHECK (reference ~ '^[0-9a-f]{64}$'),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz
);
ALTER TABLE luminix.whatsapp_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.whatsapp_dispatches FORCE ROW LEVEL SECURITY;
CREATE POLICY dispatch_owner ON luminix.whatsapp_dispatches TO CURRENT_USER USING (true) WITH CHECK (true);
REVOKE ALL ON luminix.whatsapp_dispatches FROM PUBLIC, luminix_api;
CREATE FUNCTION luminix.claim_whatsapp_dispatch(p_reference text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO luminix.whatsapp_dispatches(reference) VALUES (p_reference) ON CONFLICT DO NOTHING;
  RETURN FOUND;
END $$;
CREATE FUNCTION luminix.accept_whatsapp_dispatch(p_reference text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE luminix.whatsapp_dispatches SET accepted_at = now() WHERE reference = p_reference AND accepted_at IS NULL
$$;
REVOKE ALL ON FUNCTION luminix.claim_whatsapp_dispatch(text), luminix.accept_whatsapp_dispatch(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.claim_whatsapp_dispatch(text), luminix.accept_whatsapp_dispatch(text) TO luminix_api;
