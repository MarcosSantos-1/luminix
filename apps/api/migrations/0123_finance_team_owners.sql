-- Financeiro da equipe: quem é a dona. A dona não recebe "Pagar" e, se não atende, nem aparece.
-- Devolve o acesso 'owner' e a ficha de profissional ligada a ele.
CREATE FUNCTION luminix.finance_team_owners(p_clinic uuid)
RETURNS TABLE (id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  RETURN QUERY
  WITH owners AS (
    SELECT m.id FROM luminix.clinic_memberships m
      JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
     WHERE m.clinic_id = p_clinic AND r.name = 'owner'
  )
  SELECT o.id FROM owners o
  UNION
  SELECT p.id FROM luminix.professionals p
   WHERE p.clinic_id = p_clinic AND p.membership_id IN (SELECT o.id FROM owners o);
END $$;
REVOKE ALL ON FUNCTION luminix.finance_team_owners(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.finance_team_owners(uuid) TO luminix_api;
