-- Área do cliente: até 10 serviços fixados (todos os cartões da tela inicial) e mais cores.

CREATE OR REPLACE FUNCTION luminix.set_client_app_appearance(p_clinic uuid, p_theme text, p_services jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  IF p_theme IS NULL OR p_theme NOT IN ('', 'rosa', 'grafite', 'violeta', 'dourado', 'esmeralda', 'azul', 'salmao', 'coral', 'blush', 'pink', 'lilas', 'nude', 'terracota', 'vinho', 'turquesa', 'oliva', 'fucsia', 'rubi', 'tangerina', 'indigo', 'oceano', 'ceu', 'menta', 'ameixa', 'cafe', 'preto')
    OR jsonb_typeof(p_services) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_services) > 10
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_services) x(item)
      WHERE jsonb_typeof(x.item) <> 'string'
        OR x.item #>> '{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  THEN
    RAISE EXCEPTION 'Invalid client app appearance' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(DISTINCT x.id) FROM jsonb_array_elements_text(p_services) x(id))
      <> jsonb_array_length(p_services)
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_services) x(id)
      WHERE NOT EXISTS (SELECT 1 FROM luminix.services s
        WHERE s.clinic_id = p_clinic AND s.id = x.id::uuid AND s.status = 'active'))
  THEN
    RAISE EXCEPTION 'Invalid client app services' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.clinic_profiles
    SET public_showcase = public_showcase
        || jsonb_build_object('clientApp', jsonb_build_object('theme', p_theme, 'services', p_services)),
      updated_at = now()
    WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile unavailable' USING ERRCODE = '22023'; END IF;
END $$;
