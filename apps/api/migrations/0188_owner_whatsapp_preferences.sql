-- Mensagens do Luminix no WhatsApp da dona do espaço: cada tipo pode ser desligado em
-- Configurações → Contato. Guardamos só o que foi desligado; tudo começa ligado.
--   agenda   — "bom dia" com as clientes do dia
--   report   — resumo do mês anterior
--   payments — Pix de sinal ou vale-presente para conferir e sinal para devolver
--   art      — artes feitas no painel, quando ficam prontas
ALTER TABLE luminix.clinic_profiles
  ADD COLUMN owner_whatsapp_muted text[] NOT NULL DEFAULT '{}'
    CHECK (owner_whatsapp_muted <@ ARRAY['agenda', 'report', 'payments', 'art']::text[]);

CREATE FUNCTION luminix.staff_set_owner_whatsapp(p_clinic uuid, p_kind text, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_enabled IS NULL
     OR p_kind IS NULL OR p_kind NOT IN ('agenda', 'report', 'payments', 'art') THEN
    RAISE EXCEPTION 'Invalid setting' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  UPDATE luminix.clinic_profiles
     SET owner_whatsapp_muted = CASE
       WHEN p_enabled THEN array_remove(owner_whatsapp_muted, p_kind)
       WHEN p_kind = ANY (owner_whatsapp_muted) THEN owner_whatsapp_muted
       ELSE array_append(owner_whatsapp_muted, p_kind) END
   WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Complete onboarding first' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.staff_set_owner_whatsapp(uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.staff_set_owner_whatsapp(uuid, text, boolean) TO luminix_api;

-- Lida pelo envio de avisos, que roda fora da sessão de uma pessoa: só diz sim ou não.
CREATE FUNCTION luminix.owner_whatsapp_muted(p_clinic uuid, p_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce((SELECT p_kind = ANY (p.owner_whatsapp_muted) FROM luminix.clinic_profiles p
                    WHERE p.clinic_id = p_clinic), false)
$$;
REVOKE ALL ON FUNCTION luminix.owner_whatsapp_muted(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.owner_whatsapp_muted(uuid, text) TO luminix_api;
