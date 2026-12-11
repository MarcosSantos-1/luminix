-- As atividades começam zeradas: o que o cadastro inicial cria sozinho (serviços) não é
-- novidade para quem acabou de entrar. O registro de auditoria continua intacto.

CREATE FUNCTION luminix.is_setup_activity(p_clinic uuid, p_entity text, p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT p_entity = 'services' AND EXISTS (SELECT 1 FROM luminix.onboarding_drafts d
    WHERE d.clinic_id = p_clinic AND d.completed_at IS NOT NULL
      AND p_at <= d.completed_at + interval '2 minutes')
$$;
REVOKE ALL ON FUNCTION luminix.is_setup_activity(uuid, text, timestamptz) FROM PUBLIC;

CREATE OR REPLACE FUNCTION luminix.list_recent_activity(p_clinic uuid, p_limit integer)
RETURNS TABLE (entity text, action text, label text, detail text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Invalid activity request' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'audit:read');
  RETURN QUERY
  SELECT l.entity_table, l.action,
    CASE l.entity_table
      WHEN 'appointments' THEN (SELECT c.display_name FROM luminix.appointments a
        JOIN luminix.clinic_clients c ON c.clinic_id = a.clinic_id AND c.id = a.clinic_client_id
        WHERE a.clinic_id = p_clinic AND a.id = (l.entity_key->>'id')::uuid)
      WHEN 'clinic_clients' THEN (SELECT display_name FROM luminix.clinic_clients
        WHERE clinic_id = p_clinic AND id = (l.entity_key->>'id')::uuid)
      WHEN 'services' THEN (SELECT name FROM luminix.services
        WHERE clinic_id = p_clinic AND id = (l.entity_key->>'id')::uuid)
      WHEN 'finance_entries' THEN (SELECT description FROM luminix.finance_entries
        WHERE clinic_id = p_clinic AND id = (l.entity_key->>'id')::uuid)
      WHEN 'inventory_movements' THEN (SELECT i.name FROM luminix.inventory_movements m
        JOIN luminix.inventory_items i ON i.clinic_id = m.clinic_id AND i.id = m.item_id
        WHERE m.clinic_id = p_clinic AND m.id = (l.entity_key->>'id')::uuid)
      WHEN 'media_items' THEN (SELECT f.name FROM luminix.media_items i
        JOIN luminix.media_folders f ON f.clinic_id = i.clinic_id AND f.id = i.folder_id
        WHERE i.clinic_id = p_clinic AND i.id = (l.entity_key->>'id')::uuid)
      WHEN 'promotions' THEN (SELECT name FROM luminix.promotions
        WHERE clinic_id = p_clinic AND id = (l.entity_key->>'id')::uuid)
    END,
    CASE l.entity_table
      WHEN 'appointments' THEN (SELECT s.name || ' · ' || to_char(a.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI')
        FROM luminix.appointments a JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
        WHERE a.clinic_id = p_clinic AND a.id = (l.entity_key->>'id')::uuid)
      WHEN 'finance_entries' THEN (SELECT to_char(amount_cents / 100.0, 'FM999G999G990D00')
        FROM luminix.finance_entries WHERE clinic_id = p_clinic AND id = (l.entity_key->>'id')::uuid)
      WHEN 'inventory_movements' THEN (SELECT CASE m.kind WHEN 'in' THEN 'Entrada' WHEN 'out' THEN 'Saída' ELSE 'Ajuste' END
        || ' · saldo ' || trim(to_char(m.balance, 'FM99999990D##'))
        FROM luminix.inventory_movements m WHERE m.clinic_id = p_clinic AND m.id = (l.entity_key->>'id')::uuid)
      ELSE NULL
    END,
    l.created_at
  FROM luminix.audit_logs l
  WHERE l.clinic_id = p_clinic
    AND NOT luminix.is_setup_activity(l.clinic_id, l.entity_table::text, l.created_at)
    AND l.entity_table IN ('appointments', 'clinic_clients', 'services', 'finance_entries',
      'inventory_movements', 'media_items', 'promotions')
    AND (l.action = 'INSERT' OR (l.entity_table IN ('appointments', 'services') AND 'status' = ANY (l.changed_fields)))
  ORDER BY l.created_at DESC, l.id DESC
  LIMIT p_limit;
END $$;

CREATE OR REPLACE FUNCTION luminix.list_activity(
  p_clinic uuid, p_view text, p_entity text, p_before timestamptz, p_limit integer)
RETURNS TABLE (id uuid, entity text, action text, label text, detail text, actor text,
  state text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_view NOT IN ('inbox', 'archived')
    OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid activity request' USING ERRCODE = '22023';
  END IF;
  SELECT a.membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'audit:read') a;
  RETURN QUERY
  SELECT l.id, l.entity_table, l.action, t.label, t.detail,
    coalesce(m.display_name, CASE WHEN r.name = 'owner' THEN p.owner_name END, 'Equipe'),
    s.state, l.created_at
  FROM luminix.audit_logs l
  LEFT JOIN luminix.activity_states s ON s.clinic_id = l.clinic_id AND s.membership_id = v_member
    AND s.audit_log_id = l.id
  LEFT JOIN luminix.clinic_memberships m ON m.clinic_id = l.clinic_id AND m.identity_id = l.actor_identity_id
  LEFT JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
  LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = l.clinic_id
  LEFT JOIN LATERAL luminix.activity_text(p_clinic, l.entity_table, l.entity_key) t ON true
  WHERE l.clinic_id = p_clinic
    AND NOT luminix.is_setup_activity(l.clinic_id, l.entity_table::text, l.created_at)
    AND l.entity_table IN ('appointments', 'clinic_clients', 'services', 'finance_entries',
      'inventory_movements', 'media_items', 'promotions', 'professionals', 'clinic_memberships')
    AND (l.action = 'INSERT' OR (l.entity_table IN ('appointments', 'services', 'clinic_memberships')
      AND 'status' = ANY (l.changed_fields)))
    AND (p_entity IS NULL OR l.entity_table = p_entity)
    AND (p_before IS NULL OR l.created_at < p_before)
    AND CASE p_view WHEN 'inbox' THEN s.state IS NULL OR s.state = 'read'
      ELSE s.state = 'archived' END
  ORDER BY l.created_at DESC, l.id DESC
  LIMIT p_limit;
END $$;

CREATE OR REPLACE FUNCTION luminix.unread_activity_count(p_clinic uuid)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT a.membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'audit:read') a;
  RETURN (SELECT count(*) FROM luminix.audit_logs l
    WHERE l.clinic_id = p_clinic AND l.created_at > now() - interval '30 days'
      AND NOT luminix.is_setup_activity(l.clinic_id, l.entity_table::text, l.created_at)
      AND l.actor_identity_id IS DISTINCT FROM nullif(current_setting('luminix.identity_id', true), '')::uuid
      AND l.entity_table IN ('appointments', 'clinic_clients', 'services', 'finance_entries',
        'inventory_movements', 'media_items', 'promotions', 'professionals', 'clinic_memberships')
      AND (l.action = 'INSERT' OR (l.entity_table IN ('appointments', 'services', 'clinic_memberships')
        AND 'status' = ANY (l.changed_fields)))
      AND NOT EXISTS (SELECT 1 FROM luminix.activity_states s WHERE s.clinic_id = p_clinic
        AND s.membership_id = v_member AND s.audit_log_id = l.id));
END $$;
