-- Painel da Kommite: a conta principal não depende de nenhum espaço. O administrador da plataforma
-- já é reconhecido pela identidade (platform_admins); aqui o vínculo de DONO que sobrou no espaço de
-- teste vira acesso de suporte (oculto, dá para encerrar), e o cadastro deixa de apontar para ele.
-- Nada é apagado: o espaço, a agenda e o profissional continuam como estavam.

-- Tira o vínculo real do admin com um espaço (vira suporte). Só mexe na própria identidade.
CREATE FUNCTION luminix.platform_detach_own_space(p_identity uuid, p_clinic uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  PERFORM set_config('luminix.identity_id', p_identity::text, true);
  UPDATE luminix.clinic_memberships SET support = true, display_name = 'Suporte Kommite',
         contact_email = NULL
   WHERE clinic_id = p_clinic AND identity_id = p_identity AND NOT support
   RETURNING id INTO v_member;
  IF v_member IS NULL THEN RETURN false; END IF;
  -- O profissional (e o histórico da agenda dele) fica no espaço, sem conta ligada.
  UPDATE luminix.professionals SET membership_id = NULL
   WHERE clinic_id = p_clinic AND membership_id = v_member;
  DELETE FROM luminix.owner_clinic_bootstraps WHERE identity_id = p_identity AND clinic_id = p_clinic;
  RETURN true;
END $$;

-- Em quais espaços a conta do admin entra, e como.
CREATE FUNCTION luminix.platform_account(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('clinicId', c.id, 'name', c.name,
      'slug', c.slug, 'clinicStatus', c.status, 'role', r.name, 'support', m.support)
      ORDER BY m.support, c.name), '[]'::jsonb)
    FROM luminix.clinic_memberships m
    JOIN luminix.clinics c ON c.id = m.clinic_id
    JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
    WHERE m.identity_id = p_identity AND m.status = 'active');
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['platform_detach_own_space(uuid, uuid)', 'platform_account(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION luminix.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION luminix.%s TO luminix_api', f);
  END LOOP;
END $$;

-- Pedido do dono em 2026-12-26: desvincular a conta principal do Studio Osíris (espaço de teste).
SELECT luminix.platform_detach_own_space(a.identity_id, c.id)
  FROM luminix.platform_admins a
  JOIN luminix.identities i ON i.id = a.identity_id AND i.status = 'active'
       AND i.firebase_uid = 'pFKf2323lpRZ8Q3IoULxeEpESI63'
  JOIN luminix.clinics c ON c.slug = 'osiris';
