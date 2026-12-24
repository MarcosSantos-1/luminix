-- One monthly credit per two distinct nonfailed versions of the same creative.
-- Preview the incoming campaign under the existing enqueue lock, including at the cap.
CREATE FUNCTION luminix.marketing_revision_credits(p_clinic uuid, p_incoming uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH active AS (
    SELECT g.campaign_id
      FROM luminix.marketing_ai_queue q
      JOIN luminix.marketing_generations g ON g.clinic_id=q.clinic_id AND g.id=q.generation_id
     WHERE q.clinic_id=p_clinic AND NOT q.failed AND q.created_at >= date_trunc('month',now())
    UNION SELECT p_incoming WHERE p_incoming IS NOT NULL
  ), series AS (
    SELECT CASE
      -- WhatsApp imports a fresh pair once per conversation. A swap is still an edit.
      WHEN c.brief#>>'{request,exactHeadline}' IS NOT NULL
        AND c.brief#>>'{media,beforeKey}' IS NOT NULL AND c.brief#>>'{media,afterKey}' IS NOT NULL
      THEN jsonb_build_array(least(c.brief#>>'{media,beforeKey}',c.brief#>>'{media,afterKey}'),
                             greatest(c.brief#>>'{media,beforeKey}',c.brief#>>'{media,afterKey}'))
      ELSE jsonb_build_array(coalesce(c.brief->>'revisionRoot',c.id::text)) END AS original
    FROM active a JOIN luminix.marketing_campaigns c ON c.id=a.campaign_id AND c.clinic_id=p_clinic
  )
  SELECT coalesce(sum((versions+1)/2),0)::integer
    FROM (SELECT count(*) AS versions FROM series GROUP BY original) grouped
$$;
REVOKE ALL ON FUNCTION luminix.marketing_revision_credits(uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION luminix.marketing_month_creatives(p_clinic uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT luminix.marketing_revision_credits(p_clinic,NULL)
$$;

CREATE OR REPLACE FUNCTION luminix.marketing_enqueue(
  p_clinic uuid, p_campaign uuid, p_items jsonb, p_limits jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_new jsonb; v_reserve numeric; v_count integer; v_used numeric;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) > 4 THEN
    RAISE EXCEPTION 'Invalid items' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(76241104);
  PERFORM set_config('luminix.marketing_engine', 'on', true);
  -- ORDER BY ord: the anti-join may reorder rows, and the main piece must be made first.
  SELECT coalesce(jsonb_agg(item ORDER BY ord), '[]'::jsonb),
         coalesce(sum((item->>'reserveUsd')::numeric), 0), count(*)
    INTO v_new, v_reserve, v_count
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS i(item, ord)
   WHERE NOT EXISTS (SELECT 1 FROM luminix.marketing_ai_queue q
                      WHERE q.generation_id = (item->>'id')::uuid);
  IF v_count = 0 THEN
    PERFORM set_config('luminix.marketing_engine', 'off', true);
    RETURN;
  END IF;

  SELECT coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
                    WHERE created_at >= date_trunc('day', now())), 0)
       + coalesce((SELECT sum(reserved_usd) FROM luminix.marketing_ai_queue WHERE NOT done), 0)
    INTO v_used;
  IF v_used + v_reserve > (p_limits->>'globalDayUsd')::numeric THEN
    RAISE EXCEPTION 'Marketing global limit' USING ERRCODE = '55000';
  END IF;
  SELECT coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
                    WHERE created_at >= date_trunc('month', now())), 0)
       + coalesce((SELECT sum(reserved_usd) FROM luminix.marketing_ai_queue WHERE NOT done), 0)
    INTO v_used;
  IF v_used + v_reserve > (p_limits->>'globalMonthUsd')::numeric THEN
    RAISE EXCEPTION 'Marketing global limit' USING ERRCODE = '55000';
  END IF;
  SELECT coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
                    WHERE clinic_id = p_clinic AND created_at >= date_trunc('month', now())), 0)
       + coalesce((SELECT sum(reserved_usd) FROM luminix.marketing_ai_queue
                    WHERE clinic_id = p_clinic AND NOT done), 0)
    INTO v_used;
  IF v_used + v_reserve > (p_limits->>'clinicMonthUsd')::numeric THEN
    RAISE EXCEPTION 'Marketing clinic limit' USING ERRCODE = '55000';
  END IF;
  IF luminix.marketing_revision_credits(p_clinic, p_campaign)
       > (p_limits->>'clinicMonthImages')::integer THEN
    RAISE EXCEPTION 'Marketing clinic limit' USING ERRCODE = '55000';
  END IF;

  INSERT INTO luminix.marketing_generations (id, clinic_id, campaign_id, format, mode)
    SELECT (item->>'id')::uuid, p_clinic, p_campaign, item->>'format', item->>'mode'
      FROM jsonb_array_elements(v_new) item;
  INSERT INTO luminix.marketing_ai_queue (generation_id, clinic_id, reserved_usd, created_at)
    SELECT (item->>'id')::uuid, p_clinic, (item->>'reserveUsd')::numeric,
           now() + make_interval(secs => (ord * 0.001)::double precision)
      FROM jsonb_array_elements(v_new) WITH ORDINALITY AS n(item, ord);
  PERFORM set_config('luminix.marketing_engine', 'off', true);
END $$;
