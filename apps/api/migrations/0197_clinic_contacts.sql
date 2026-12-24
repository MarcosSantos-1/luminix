-- Lista de contatos importada pelo espaço (VCF do celular ou planilha). Não são clientes: ninguém
-- aqui recebe mensagem, tem ficha ou conta. Serve só para escolher nome e número na hora de
-- "Adicionar cliente", em vez de digitar.
CREATE TABLE luminix.clinic_contacts (
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  phone text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, phone)
);
ALTER TABLE luminix.clinic_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.clinic_contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.clinic_contacts
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.clinic_contacts FROM PUBLIC;
GRANT SELECT ON luminix.clinic_contacts TO luminix_api;

-- Busca sem acento: "amelia" encontra "Amélia dos bolos".
CREATE FUNCTION luminix.fold_name(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT translate(lower(coalesce(p_name, '')),
    'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')
$$;
REVOKE ALL ON FUNCTION luminix.fold_name(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.fold_name(text) TO luminix_api;

-- Importar de novo só acrescenta os números novos e atualiza os nomes.
CREATE FUNCTION luminix.import_clinic_contacts(p_clinic uuid, p_contacts jsonb)
RETURNS TABLE (added integer, total integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_added integer; v_total integer;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR jsonb_typeof(p_contacts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_contacts) > 500 THEN
    RAISE EXCEPTION 'Invalid contacts' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  WITH saved AS (
    INSERT INTO luminix.clinic_contacts AS c (clinic_id, phone, name)
      SELECT DISTINCT ON (item->>'phone') p_clinic, item->>'phone', btrim(item->>'name')
        FROM jsonb_array_elements(p_contacts) item
       ORDER BY item->>'phone'
      ON CONFLICT (clinic_id, phone) DO UPDATE SET name = EXCLUDED.name
      RETURNING (xmax = 0) AS fresh
  )
  SELECT count(*) FILTER (WHERE fresh) INTO v_added FROM saved;
  SELECT count(*) INTO v_total FROM luminix.clinic_contacts WHERE clinic_id = p_clinic;
  IF v_total > 10000 THEN
    RAISE EXCEPTION 'Contact limit reached' USING ERRCODE = '55000';
  END IF;
  RETURN QUERY SELECT v_added, v_total;
END $$;
REVOKE ALL ON FUNCTION luminix.import_clinic_contacts(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.import_clinic_contacts(uuid, jsonb) TO luminix_api;

CREATE FUNCTION luminix.clear_clinic_contacts(p_clinic uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_count integer;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  DELETE FROM luminix.clinic_contacts WHERE clinic_id = p_clinic;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION luminix.clear_clinic_contacts(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.clear_clinic_contacts(uuid) TO luminix_api;
