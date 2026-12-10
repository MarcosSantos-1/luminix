-- Sex, birth date and CPF are answered once. What the space already has (or what she answered
-- before) wins over anything the client area sends later; only the team changes it.
CREATE FUNCTION luminix.client_known_identity(p_slug text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
      'sex', coalesce(cc.sex,
        luminix.anamnesis_field(cc.client_anamnesis, 'sex'),
        luminix.anamnesis_field(p.anamnesis, 'sex')),
      'birthDate', coalesce(to_char(cc.birth_date, 'YYYY-MM-DD'),
        luminix.anamnesis_field(cc.client_anamnesis, 'birthDate'),
        luminix.anamnesis_field(p.anamnesis, 'birthDate')),
      'cpf', coalesce(cc.tax_id,
        luminix.anamnesis_field(cc.client_anamnesis, 'cpf'),
        luminix.anamnesis_field(p.anamnesis, 'cpf'))))
    FROM luminix.client_profiles p
    LEFT JOIN LATERAL (
      SELECT x.sex, x.birth_date, x.tax_id, x.client_anamnesis
        FROM luminix.clinic_clients x
        JOIN luminix.clinics c ON c.id = x.clinic_id
       WHERE x.client_profile_id = p.id AND x.client_removed_at IS NULL
         AND (p_slug IS NULL OR c.slug = p_slug)
       ORDER BY (x.tax_id IS NOT NULL) DESC, (x.birth_date IS NOT NULL) DESC, x.created_at
       LIMIT 1
    ) cc ON true
   WHERE p.identity_id = luminix.client_identity()
$$;
REVOKE ALL ON FUNCTION luminix.client_known_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.client_known_identity(text) TO luminix_api;
