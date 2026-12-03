-- Saved cards (ADR-040 revision 2026-12-03): the client's Stripe customer on the space's own
-- connected account. Only the customer id is kept here; card data never leaves Stripe.

CREATE TABLE luminix.client_stripe_customers (
  clinic_id uuid NOT NULL,
  clinic_client_id uuid NOT NULL,
  account_id text NOT NULL CHECK (account_id ~ '^acct_'),
  customer_id text NOT NULL CHECK (customer_id ~ '^cus_'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, clinic_client_id, account_id),
  FOREIGN KEY (clinic_id, clinic_client_id) REFERENCES luminix.clinic_clients(clinic_id, id)
    ON DELETE CASCADE
);
REVOKE ALL ON luminix.client_stripe_customers FROM PUBLIC, luminix_api;
ALTER TABLE luminix.client_stripe_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.client_stripe_customers FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.client_stripe_customers
  USING (clinic_id = luminix.current_clinic_id()) WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.client_stripe_customers
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();

CREATE FUNCTION luminix.client_stripe_customer(p_clinic uuid, p_client uuid, p_account text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT customer_id FROM luminix.client_stripe_customers
           WHERE clinic_id = p_clinic AND clinic_client_id = p_client AND account_id = p_account);
END $$;

-- First write wins: two requests at once keep one customer.
CREATE FUNCTION luminix.client_save_stripe_customer(
  p_clinic uuid, p_client uuid, p_account text, p_customer text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT luminix.client_owns_record(p_clinic, p_client) THEN
    RAISE EXCEPTION 'Client access denied' USING ERRCODE = '42501';
  END IF;
  INSERT INTO luminix.client_stripe_customers (clinic_id, clinic_client_id, account_id, customer_id)
  VALUES (p_clinic, p_client, p_account, p_customer)
  ON CONFLICT (clinic_id, clinic_client_id, account_id) DO NOTHING;
  RETURN luminix.client_stripe_customer(p_clinic, p_client, p_account);
END $$;

DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'luminix.client_stripe_customer(uuid, uuid, text)',
    'luminix.client_save_stripe_customer(uuid, uuid, text, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO luminix_api', fn);
  END LOOP;
END $$;
