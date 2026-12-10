-- Monthly art limit counts creatives (campaigns), not images: a campaign in feed, story and
-- square, its extra materials and new versions count once. The cost caps still bound each image.

CREATE FUNCTION luminix.marketing_month_creatives(p_clinic uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT count(DISTINCT g.campaign_id)::integer
    FROM luminix.marketing_ai_queue q
    JOIN luminix.marketing_generations g ON g.id = q.generation_id
   WHERE q.clinic_id = p_clinic AND NOT q.failed AND q.created_at >= date_trunc('month', now())
$$;
REVOKE ALL ON FUNCTION luminix.marketing_month_creatives(uuid) FROM PUBLIC;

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
  -- One creative = one campaign, whatever its formats, extra materials or new versions.
  IF NOT EXISTS (SELECT 1 FROM luminix.marketing_ai_queue q
                   JOIN luminix.marketing_generations g ON g.id = q.generation_id
                  WHERE q.clinic_id = p_clinic AND g.campaign_id = p_campaign AND NOT q.failed
                    AND q.created_at >= date_trunc('month', now()))
     AND luminix.marketing_month_creatives(p_clinic) + 1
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

CREATE OR REPLACE FUNCTION luminix.marketing_clinic_usage(p_clinic uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object(
    'costUsd', coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
      WHERE clinic_id = p_clinic AND created_at >= date_trunc('month', now())), 0),
    'images', luminix.marketing_month_creatives(p_clinic));
END $$;
