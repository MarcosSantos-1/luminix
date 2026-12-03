-- Dados que a cliente edita em "Meus dados" passam a valer também na ficha de cada espaço
-- vinculado. Na 0034, o espaço copiava nome, telefone e e-mail uma única vez (ao vincular), então
-- quem entrou com Google e corrigiu o nome continuava aparecendo com o nome antigo. Cada campo só
-- acompanha a cliente enquanto o espaço não o alterou: o que a gestora editou é preservado.
-- CREATE OR REPLACE preserva os grants da 0034.

CREATE OR REPLACE FUNCTION luminix.client_save_profile(p_name text, p_email text, p_phone text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_old luminix.client_profiles%ROWTYPE;
BEGIN
  SELECT * INTO v_old FROM luminix.client_profiles
   WHERE identity_id = luminix.client_identity() FOR UPDATE;
  INSERT INTO luminix.client_profiles (identity_id, display_name, contact_email, contact_phone)
  VALUES (luminix.client_identity(), p_name, p_email, p_phone)
  ON CONFLICT (identity_id) DO UPDATE SET
    display_name = EXCLUDED.display_name, contact_email = EXCLUDED.contact_email,
    contact_phone = EXCLUDED.contact_phone, updated_at = now();
  IF v_old.id IS NOT NULL THEN
    UPDATE luminix.clinic_clients SET
      display_name = CASE WHEN display_name IS NOT DISTINCT FROM v_old.display_name
        THEN p_name ELSE display_name END,
      contact_email = CASE WHEN contact_email IS NOT DISTINCT FROM v_old.contact_email
        THEN p_email ELSE contact_email END,
      contact_phone = CASE WHEN contact_phone IS NOT DISTINCT FROM v_old.contact_phone
        THEN p_phone ELSE contact_phone END
     WHERE client_profile_id = v_old.id;
  END IF;
END $$;
