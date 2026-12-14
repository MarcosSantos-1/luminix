-- Painel da Kommite: lista quem entra em cada espaço (dono e equipe) e recupera um acesso
-- perdido. O e-mail e a senha ficam no Firebase; o banco guarda só o UID e o e-mail de contato do
-- vínculo, que passa a ser o novo endereço em todos os espaços da pessoa.

CREATE FUNCTION luminix.platform_clinic_members(p_identity uuid, p_clinic uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'uid', i.firebase_uid, 'name', m.display_name, 'contactEmail', m.contact_email,
      'role', r.name, 'status', m.status, 'identityStatus', i.status,
      'lastSeenAt', i.last_seen_at, 'createdAt', m.created_at,
      'spaces', (SELECT count(*) FROM luminix.clinic_memberships o
                  WHERE o.identity_id = m.identity_id AND o.status = 'active'))
      ORDER BY (r.name = 'owner') DESC, m.status, coalesce(m.display_name, ''), m.created_at), '[]'::jsonb)
    FROM luminix.clinic_memberships m
    JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
    JOIN luminix.identities i ON i.id = m.identity_id
    WHERE m.clinic_id = p_clinic AND m.status = 'active'
  );
END $$;
REVOKE ALL ON FUNCTION luminix.platform_clinic_members(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_clinic_members(uuid, uuid) TO luminix_api;

-- UID e nome do vínculo ativo, para a API redefinir o acesso no Firebase.
CREATE FUNCTION luminix.platform_member_account(p_identity uuid, p_clinic uuid, p_membership uuid)
RETURNS TABLE (firebase_uid text, display_name text, clinic_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN QUERY
    SELECT i.firebase_uid, m.display_name, c.name
    FROM luminix.clinic_memberships m
    JOIN luminix.identities i ON i.id = m.identity_id
    JOIN luminix.clinics c ON c.id = m.clinic_id
    WHERE m.clinic_id = p_clinic AND m.id = p_membership AND m.status = 'active'
      AND i.status = 'active' AND i.firebase_uid IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION luminix.platform_member_account(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_member_account(uuid, uuid, uuid) TO luminix_api;

-- Depois de trocar o e-mail no Firebase: o contato de todos os vínculos da pessoa acompanha.
CREATE FUNCTION luminix.platform_member_email_changed(
  p_identity uuid, p_clinic uuid, p_membership uuid, p_email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_person uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_email IS NULL OR length(p_email) > 254
     OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Invalid email' USING ERRCODE = '22023';
  END IF;
  SELECT identity_id INTO v_person FROM luminix.clinic_memberships
   WHERE clinic_id = p_clinic AND id = p_membership;
  IF v_person IS NULL THEN RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002'; END IF;
  UPDATE luminix.clinic_memberships SET contact_email = lower(p_email)
   WHERE identity_id = v_person;
END $$;
REVOKE ALL ON FUNCTION luminix.platform_member_email_changed(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_member_email_changed(uuid, uuid, uuid, text) TO luminix_api;
