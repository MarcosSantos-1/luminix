-- Dia personalizado do espaço (ex.: hoje até 21h) vale para quem segue o espaço: a única pessoa que
-- atende e quem tem o mesmo início e fim do espaço naquele dia da semana. As pausas dela ficam; o
-- fim do turno deixa de limitar o dia. Mesma regra de onSpaceDay (client/routes.ts), para o site
-- e a proteção de agendamentos (ADR-035) concordarem.
CREATE FUNCTION luminix.period_span(p jsonb) RETURNS integer[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT CASE WHEN count(*) = 0 THEN NULL
         ELSE ARRAY[min(luminix.hhmm(x->>'start')), max(luminix.hhmm(x->>'end'))] END
    FROM jsonb_array_elements(coalesce(p, '[]'::jsonb)) x
$$;
REVOKE ALL ON FUNCTION luminix.period_span(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.period_span(jsonb) TO luminix_api;

-- Horário habitual com o primeiro início e o último fim abertos (00:00 e 24:00): as pausas ficam.
CREATE FUNCTION luminix.open_period_ends(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'start', CASE WHEN i = 1 THEN '00:00' ELSE x->>'start' END,
      'end', CASE WHEN i = n THEN '24:00' ELSE x->>'end' END) ORDER BY i), '[]'::jsonb)
    FROM (SELECT x, row_number() OVER (ORDER BY luminix.hhmm(x->>'start')) AS i,
                 count(*) OVER () AS n
            FROM jsonb_array_elements(coalesce(p, '[]'::jsonb)) x) t
$$;
REVOKE ALL ON FUNCTION luminix.open_period_ends(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.open_period_ends(jsonb) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.schedule_appointment_states(p_clinic uuid)
RETURNS TABLE (appointment_id uuid, state text, closed boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH zone AS (
    SELECT coalesce((SELECT timezone FROM luminix.clinic_settings WHERE clinic_id = p_clinic),
      'America/Sao_Paulo') AS tz
  ), open AS (
    SELECT a.id, a.service_id, a.client_package_id, a.professional_id,
           (a.starts_at AT TIME ZONE zone.tz) AS ls, (a.ends_at AT TIME ZONE zone.tz) AS le
      FROM luminix.appointments a CROSS JOIN zone
     WHERE a.clinic_id = p_clinic AND a.status IN ('scheduled', 'confirmed') AND a.starts_at > now()
  ), solo AS (
    SELECT count(*) = 1 AS only_one FROM luminix.professionals
     WHERE clinic_id = p_clinic AND status = 'active' AND attends
  ), day AS (
    SELECT open.*, ls::date AS d, extract(dow FROM ls)::int AS dow,
           extract(hour FROM ls)::int * 60 + extract(minute FROM ls)::int AS s,
           (le::date - ls::date) * 1440 + extract(hour FROM le)::int * 60
             + extract(minute FROM le)::int AS e
      FROM open
  ), rule AS (
    SELECT x.*,
      CASE
        WHEN x.professional_id IS NULL THEN coalesce(o.is_available, w.is_available, false)
        WHEN NOT coalesce(p.attends, false) THEN false
        WHEN po.id IS NOT NULL THEN coalesce(o.is_available, w.is_available, false) AND po.is_available
        WHEN o.id IS NOT NULL AND f.follows THEN o.is_available
        WHEN o.id IS NOT NULL THEN o.is_available AND coalesce(pw.is_available, true)
        WHEN pw.id IS NOT NULL THEN pw.is_available
        ELSE coalesce(w.is_available, false)
      END AS available,
      CASE
        WHEN x.professional_id IS NULL OR po.id IS NOT NULL OR o.id IS NOT NULL
          THEN coalesce(o.periods, w.periods)
        WHEN pw.id IS NOT NULL THEN pw.periods
        ELSE w.periods
      END AS a_periods,
      CASE
        WHEN x.professional_id IS NULL THEN NULL
        WHEN po.id IS NOT NULL THEN po.periods
        WHEN o.id IS NOT NULL AND f.follows THEN
          CASE WHEN pw.is_available THEN luminix.open_period_ends(pw.periods) END
        WHEN o.id IS NOT NULL THEN pw.periods
        ELSE NULL
      END AS b_periods,
      EXISTS (
        SELECT 1 FROM luminix.schedule_closures c
         WHERE c.clinic_id = p_clinic AND x.d BETWEEN c.starts_on AND c.ends_on
           AND (c.professional_id IS NULL OR c.professional_id = x.professional_id)
      ) AS in_closure
      FROM day x
      CROSS JOIN solo
      LEFT JOIN luminix.professionals p ON p.clinic_id = p_clinic AND p.id = x.professional_id
      LEFT JOIN luminix.schedule_overrides o ON o.clinic_id = p_clinic AND o.local_date = x.d
      LEFT JOIN luminix.weekly_availability w ON w.clinic_id = p_clinic AND w.weekday = x.dow
      LEFT JOIN luminix.professional_schedule_overrides po ON po.clinic_id = p_clinic
        AND po.professional_id = x.professional_id AND po.local_date = x.d
      LEFT JOIN luminix.professional_weekly_availability pw ON pw.clinic_id = p_clinic
        AND pw.professional_id = x.professional_id AND pw.weekday = x.dow
      CROSS JOIN LATERAL (
        SELECT (o.id IS NOT NULL AND po.id IS NULL AND (solo.only_one
          OR (coalesce(pw.is_available, false) AND coalesce(w.is_available, false)
            AND luminix.period_span(pw.periods) = luminix.period_span(w.periods)))) AS follows
      ) f
  )
  SELECT r.id,
    CASE
      WHEN NOT r.available OR r.in_closure THEN 'out'
      WHEN NOT luminix.rental_fits(p_clinic, r.service_id, r.client_package_id, r.ls, r.le)
        OR luminix.exclusive_rental_blocks(p_clinic, r.service_id, r.d) THEN 'out'
      ELSE luminix.window_state(r.a_periods, r.b_periods, r.s, r.e)
    END,
    NOT r.available OR r.in_closure
  FROM rule r
$$;
