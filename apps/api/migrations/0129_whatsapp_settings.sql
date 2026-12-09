-- WhatsApp oficial ligado por padrão em todo espaço ativo; a gestora desliga no painel.
-- A lista de espaços deixa de ser um secret do Fly (ADR-052, seção 1): só guarda quem desligou.
CREATE TABLE luminix.whatsapp_settings (
  clinic_id uuid PRIMARY KEY REFERENCES luminix.clinics(id),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE luminix.whatsapp_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.whatsapp_settings FORCE ROW LEVEL SECURITY;
-- The listing below raises this flag for its own read of every space's switch.
CREATE POLICY clinic_scope ON luminix.whatsapp_settings
  USING (clinic_id = luminix.current_clinic_id()
    OR current_setting('luminix.whatsapp_worker', true) = 'on')
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.whatsapp_settings FROM PUBLIC;

CREATE FUNCTION luminix.read_whatsapp_enabled(p_clinic uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  RETURN coalesce((SELECT s.enabled FROM luminix.whatsapp_settings s WHERE s.clinic_id = p_clinic), true);
END $$;

CREATE FUNCTION luminix.save_whatsapp_enabled(p_clinic uuid, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  INSERT INTO luminix.whatsapp_settings (clinic_id, enabled) VALUES (p_clinic, coalesce(p_enabled, true))
  ON CONFLICT (clinic_id) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now();
END $$;

-- Spaces the shared WhatsApp number serves: active, not switched off. Each comes with a member who
-- holds the permissions the notices need (the owner, the oldest membership that has them all);
-- spaces without one are left out.
CREATE FUNCTION luminix.whatsapp_enabled_clinics()
RETURNS TABLE (clinic_id uuid, identity_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true); v_clinic uuid; v_identity uuid;
BEGIN
  FOR v_clinic IN SELECT c.id FROM luminix.clinics c WHERE c.status = 'active' ORDER BY c.id LOOP
    PERFORM set_config('luminix.clinic_id', v_clinic::text, true);
    PERFORM set_config('luminix.whatsapp_worker', 'on', true);
    IF NOT coalesce((SELECT s.enabled FROM luminix.whatsapp_settings s WHERE s.clinic_id = v_clinic), true) THEN
      CONTINUE;
    END IF;
    SELECT m.identity_id INTO v_identity FROM luminix.clinic_memberships m
      JOIN luminix.identities i ON i.id = m.identity_id AND i.status = 'active'
     WHERE m.clinic_id = v_clinic AND m.status = 'active'
       AND (SELECT count(*) FROM luminix.role_permissions p
             WHERE p.clinic_id = v_clinic AND p.role_id = m.role_id
               AND p.permission_code IN ('agenda:read', 'agenda:manage', 'client:read', 'client:manage')) = 4
     ORDER BY m.created_at LIMIT 1;
    IF v_identity IS NOT NULL THEN
      clinic_id := v_clinic; identity_id := v_identity; RETURN NEXT;
    END IF;
    v_identity := NULL;
  END LOOP;
  PERFORM set_config('luminix.whatsapp_worker', 'off', true);
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'read_whatsapp_enabled(uuid)', 'save_whatsapp_enabled(uuid, boolean)', 'whatsapp_enabled_clinics()'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION luminix.' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION luminix.' || f || ' TO luminix_api';
  END LOOP;
END $$;
