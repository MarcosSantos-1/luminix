-- "Movimentou" no financeiro da equipe: sessões de pacote ficam com price_cents = 0 na agenda
-- (o valor entra na venda do pacote), então a produção da pessoa só somava avulsos. Cada sessão
-- concluída de pacote passa a valer a sua parte do pacote (preço / total de sessões).

CREATE OR REPLACE FUNCTION luminix.finance_team_details(p_clinic uuid, p_month date)
RETURNS TABLE (id uuid, kind text, role text, photo_key text, photo_data text,
  salary_cents integer, benefits_cents integer, pay_day smallint, contract text, note text,
  done bigint, upcoming bigint, missed bigint, produced bigint, away_days bigint, away_kind text,
  away_now boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  RETURN QUERY

  WITH month AS (
    SELECT p_month AS first, (p_month + interval '1 month')::date AS next
  ), stats AS (
    SELECT a.professional_id,
           count(*) FILTER (WHERE a.status = 'completed') AS done,
           count(*) FILTER (WHERE a.status IN ('scheduled', 'confirmed')) AS upcoming,
           count(*) FILTER (WHERE a.status IN ('canceled', 'no_show')) AS missed,
           coalesce(sum(CASE WHEN a.client_package_id IS NOT NULL
               THEN round(cp.price_cents::numeric / greatest(cp.sessions_total, 1))
               ELSE coalesce(a.price_cents, 0) END) FILTER (WHERE a.status = 'completed'), 0)::bigint
             AS produced
      FROM luminix.appointments a
      CROSS JOIN month
      LEFT JOIN luminix.client_packages cp
        ON cp.clinic_id = a.clinic_id AND cp.id = a.client_package_id
     WHERE a.clinic_id = p_clinic AND a.professional_id IS NOT NULL
       AND (a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date >= month.first
       AND (a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date < month.next
     GROUP BY a.professional_id
  ), away AS (
    SELECT c.professional_id,
           sum(least(c.ends_on, month.next - 1) - greatest(c.starts_on, month.first) + 1) AS days,
           (array_agg(c.kind ORDER BY c.starts_on))[1] AS kind,
           bool_or(current_date BETWEEN c.starts_on AND c.ends_on) AS now
      FROM luminix.schedule_closures c, month
     WHERE c.clinic_id = p_clinic AND c.professional_id IS NOT NULL
       AND c.starts_on < month.next AND c.ends_on >= month.first
     GROUP BY c.professional_id
  )
  SELECT p.id, p.staff_kind AS kind, p.role_name AS role, photo.large_object_key AS photo_key,
         m.photo_data, s.salary_cents, s.benefits_cents, s.pay_day, s.contract, s.note,
         st.done, st.upcoming, st.missed, st.produced, aw.days AS away_days, aw.kind AS away_kind,
         aw.now AS away_now
    FROM luminix.professionals p
    LEFT JOIN luminix.media_assets photo ON photo.clinic_id = p.clinic_id
      AND photo.id = p.photo_asset_id AND photo.status = 'ready'
    LEFT JOIN luminix.clinic_memberships m ON m.clinic_id = p.clinic_id AND m.id = p.membership_id
    LEFT JOIN luminix.team_pay_settings s ON s.clinic_id = p.clinic_id AND s.professional_id = p.id
    LEFT JOIN stats st ON st.professional_id = p.id
    LEFT JOIN away aw ON aw.professional_id = p.id
   WHERE p.clinic_id = p_clinic
  UNION ALL
  SELECT m.id, CASE WHEN lower(r.name) ~ '(gest|dono|dona|propriet|s[oó]ci|admin|owner)'
                    THEN 'manager' ELSE 'other' END, r.name, NULL, m.photo_data,
         s.salary_cents, s.benefits_cents, s.pay_day, s.contract, s.note,
         NULL, NULL, NULL, NULL, NULL, NULL, NULL
    FROM luminix.clinic_memberships m
    JOIN luminix.roles r ON r.clinic_id = m.clinic_id AND r.id = m.role_id
    LEFT JOIN luminix.team_pay_settings s ON s.clinic_id = m.clinic_id AND s.membership_id = m.id
   WHERE m.clinic_id = p_clinic;
END $$;
REVOKE ALL ON FUNCTION luminix.finance_team_details(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.finance_team_details(uuid, date) TO luminix_api;
