-- Cadastro da cliente pelo site/app do espaço: a caixa "receber avisos pelo WhatsApp" grava o
-- consentimento (whatsapp_opt_in_at) na ficha, que libera a boas-vindas e os avisos de agenda.
DROP FUNCTION luminix.client_join_clinic(text, boolean);

CREATE FUNCTION luminix.client_join_clinic(p_slug text, p_share boolean, p_whatsapp boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_profile luminix.client_profiles%ROWTYPE; v_clinic uuid;
BEGIN
  SELECT * INTO v_profile FROM luminix.client_profiles WHERE identity_id = luminix.client_identity();
  IF NOT FOUND OR v_profile.display_name IS NULL THEN
    RAISE EXCEPTION 'Profile missing' USING ERRCODE = '22023';
  END IF;
  SELECT c.id INTO v_clinic FROM luminix.clinics c
    JOIN luminix.clinic_profiles p ON p.clinic_id = c.id AND p.public_enabled
   WHERE c.slug = p_slug AND c.status = 'active';
  IF v_clinic IS NULL THEN RAISE EXCEPTION 'Space unavailable' USING ERRCODE = '22023'; END IF;
  INSERT INTO luminix.clinic_clients
    (clinic_id, client_profile_id, display_name, contact_phone, contact_email, source,
     anamnesis_shared, sex, birth_date, whatsapp_opt_in_at)
  VALUES (v_clinic, v_profile.id, v_profile.display_name, v_profile.contact_phone,
    v_profile.contact_email, 'client_app', coalesce(p_share, false),
    CASE WHEN p_share THEN luminix.anamnesis_field(v_profile.anamnesis, 'sex') END,
    CASE WHEN p_share THEN luminix.anamnesis_field(v_profile.anamnesis, 'birthDate')::date END,
    CASE WHEN p_whatsapp AND v_profile.contact_phone IS NOT NULL THEN now() END)
  ON CONFLICT (clinic_id, client_profile_id) DO UPDATE SET
    -- Coming back after leaving the space counts as a new sign-up (and a new welcome).
    whatsapp_opt_in_at = CASE
      WHEN NOT coalesce(p_whatsapp, false) OR EXCLUDED.whatsapp_opt_in_at IS NULL
        THEN luminix.clinic_clients.whatsapp_opt_in_at
      WHEN luminix.clinic_clients.client_removed_at IS NOT NULL THEN now()
      ELSE coalesce(luminix.clinic_clients.whatsapp_opt_in_at, now()) END,
    client_removed_at = NULL,
    anamnesis_shared = CASE WHEN luminix.clinic_clients.client_removed_at IS NULL
      THEN luminix.clinic_clients.anamnesis_shared ELSE EXCLUDED.anamnesis_shared END;
END $$;
REVOKE ALL ON FUNCTION luminix.client_join_clinic(text, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_join_clinic(text, boolean, boolean) TO luminix_api;
