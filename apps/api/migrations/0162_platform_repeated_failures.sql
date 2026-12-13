-- Alerta quando alguém tenta várias vezes e o sistema recusa (ex.: onboarding que não conclui).
-- O log de erros passa a guardar também recusas 4xx de ações dos espaços, com o espaço.
ALTER TABLE luminix.platform_error_log ADD COLUMN clinic_id uuid;

-- Id ou código do espaço; um valor estranho nunca derruba a gravação das métricas.
CREATE FUNCTION luminix.platform_try_clinic_ref(p_ref text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RETURN luminix.resolve_clinic_ref(p_ref);
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION luminix.platform_try_clinic_ref(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION luminix.platform_record_requests(p_process text, p_minute timestamptz, p_requests integer,
  p_5xx integer, p_4xx integer, p_total_ms bigint, p_max_ms integer, p_errors jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO luminix.platform_request_stats AS s VALUES
    (date_trunc('minute', p_minute), left(p_process, 80), p_requests, p_5xx, p_4xx, p_total_ms, p_max_ms)
  ON CONFLICT (minute, process) DO UPDATE SET requests = s.requests + EXCLUDED.requests,
    errors_5xx = s.errors_5xx + EXCLUDED.errors_5xx, errors_4xx = s.errors_4xx + EXCLUDED.errors_4xx,
    total_ms = s.total_ms + EXCLUDED.total_ms, max_ms = greatest(s.max_ms, EXCLUDED.max_ms);
  INSERT INTO luminix.platform_error_log (at, process, method, route, status, message, clinic_id)
  SELECT (e->>'at')::timestamptz, left(p_process, 80), left(e->>'method', 10), left(e->>'route', 200),
         (e->>'status')::int, left(e->>'message', 500),
         CASE WHEN nullif(e->>'clinicId', '') IS NOT NULL
           THEN luminix.platform_try_clinic_ref(left(e->>'clinicId', 80)) END
    FROM jsonb_array_elements(coalesce(p_errors, '[]'::jsonb)) e
   LIMIT 100;
  DELETE FROM luminix.platform_request_stats WHERE minute < now() - interval '14 days';
  DELETE FROM luminix.platform_error_log WHERE id < (SELECT max(id) - 2000 FROM luminix.platform_error_log);
END $$;

-- Mesmo espaço, mesma ação, recusada 3 vezes ou mais na última hora.
CREATE FUNCTION luminix.platform_repeated_failures()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('clinicId', g.clinic_id, 'clinicName', c.name,
    'ownerEmail', p.contact_email, 'route', g.route, 'status', g.status, 'count', g.n,
    'message', g.message, 'last', g.last) ORDER BY g.n DESC), '[]'::jsonb)
  FROM (SELECT clinic_id, method || ' ' || route AS route, max(status) AS status, count(*) AS n,
               (array_agg(message ORDER BY at DESC))[1] AS message, max(at) AS last
          FROM luminix.platform_error_log
         WHERE clinic_id IS NOT NULL AND at > now() - interval '1 hour'
         GROUP BY clinic_id, method, route HAVING count(*) >= 3) g
  LEFT JOIN luminix.clinics c ON c.id = g.clinic_id
  LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = g.clinic_id
$$;
REVOKE ALL ON FUNCTION luminix.platform_repeated_failures() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_repeated_failures() TO luminix_api;

-- Alertas abertos com um prefixo (para o worker fechar os que pararam de falhar).
CREATE FUNCTION luminix.platform_alert_keys(p_prefix text)
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT key FROM luminix.platform_alerts WHERE firing AND starts_with(key, p_prefix)
$$;
REVOKE ALL ON FUNCTION luminix.platform_alert_keys(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_alert_keys(text) TO luminix_api;
