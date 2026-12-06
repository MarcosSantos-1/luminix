-- Motor de direção criativa (ADR-048): identidade visual, campanhas, gerações, avaliações, fila e
-- livro de custos. O espaço lê campanhas e gerações (RLS); toda escrita passa por funções.
-- A fila e os custos não têm acesso direto: só as funções, porque o limite de consumo é global.

ALTER TABLE luminix.marketing_brand
  ADD COLUMN visual jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(visual) = 'object' AND length(visual::text) <= 6000);

CREATE TABLE luminix.marketing_campaigns (
  id uuid PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  -- Same key, same request: a repeated tap never pays twice.
  request_key uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('single', 'campaign')),
  -- Snapshot of the allowed facts at request time (never client data).
  brief jsonb NOT NULL CHECK (jsonb_typeof(brief) = 'object'),
  concept jsonb,
  created_by_membership_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id),
  UNIQUE (clinic_id, request_key),
  FOREIGN KEY (clinic_id, created_by_membership_id)
    REFERENCES luminix.clinic_memberships(clinic_id, id)
);
CREATE INDEX marketing_campaigns_recent ON luminix.marketing_campaigns (clinic_id, created_at DESC);

CREATE TABLE luminix.marketing_generations (
  id uuid PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  campaign_id uuid NOT NULL,
  creative_id uuid,
  format text NOT NULL CHECK (format IN ('square', 'portrait', 'story', 'banner')),
  mode text NOT NULL CHECK (mode IN ('auto', 'integral', 'hybrid')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued', 'directing', 'generating', 'composing', 'reviewing', 'ready', 'attention', 'failed')),
  family text NOT NULL DEFAULT '',
  direction jsonb,
  composition jsonb,
  prompt text NOT NULL DEFAULT '' CHECK (length(prompt) <= 12000),
  reference_ids text[] NOT NULL DEFAULT '{}',
  models jsonb NOT NULL DEFAULT '{}'::jsonb,
  quality jsonb,
  cost_usd numeric(12,6) NOT NULL DEFAULT 0,
  base_key text,
  final_key text,
  thumb_key text,
  version integer NOT NULL DEFAULT 1,
  retries integer NOT NULL DEFAULT 0,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, id),
  FOREIGN KEY (clinic_id, campaign_id) REFERENCES luminix.marketing_campaigns(clinic_id, id),
  FOREIGN KEY (clinic_id, creative_id) REFERENCES luminix.marketing_creatives(clinic_id, id)
    ON DELETE SET NULL (creative_id)
);
CREATE INDEX marketing_generations_campaign ON luminix.marketing_generations (clinic_id, campaign_id);
CREATE INDEX marketing_generations_creative ON luminix.marketing_generations (clinic_id, creative_id);

CREATE TABLE luminix.marketing_feedback (
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  generation_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  rating smallint NOT NULL CHECK (rating IN (-1, 1)),
  tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 8),
  comment text NOT NULL DEFAULT '' CHECK (length(comment) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, generation_id, membership_id),
  FOREIGN KEY (clinic_id, generation_id) REFERENCES luminix.marketing_generations(clinic_id, id),
  FOREIGN KEY (clinic_id, membership_id) REFERENCES luminix.clinic_memberships(clinic_id, id)
);

CREATE TABLE luminix.marketing_ai_queue (
  generation_id uuid PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  reserved_usd numeric(12,6) NOT NULL DEFAULT 0,
  done boolean NOT NULL DEFAULT false,
  failed boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (clinic_id, generation_id) REFERENCES luminix.marketing_generations(clinic_id, id)
);
CREATE INDEX marketing_ai_queue_pending ON luminix.marketing_ai_queue (created_at) WHERE NOT done;

CREATE TABLE luminix.marketing_ai_usage (
  id bigserial PRIMARY KEY,
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  generation_id uuid,
  purpose text NOT NULL CHECK (length(purpose) <= 40),
  model text NOT NULL CHECK (length(model) <= 80),
  input_tokens integer NOT NULL DEFAULT 0,
  image_input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(12,6) NOT NULL CHECK (cost_usd >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX marketing_ai_usage_when ON luminix.marketing_ai_usage (created_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['marketing_campaigns', 'marketing_generations', 'marketing_feedback'] LOOP
    EXECUTE format('ALTER TABLE luminix.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE luminix.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY clinic_scope ON luminix.%I USING (clinic_id = luminix.current_clinic_id()) WITH CHECK (clinic_id = luminix.current_clinic_id())', t);
    EXECUTE format('CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.%I FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move()', t);
    EXECUTE format('REVOKE ALL ON luminix.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT ON luminix.%I TO luminix_api', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['marketing_ai_queue', 'marketing_ai_usage'] LOOP
    EXECUTE format('ALTER TABLE luminix.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE luminix.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY clinic_or_engine ON luminix.%I
      USING (clinic_id = luminix.current_clinic_id()
        OR current_setting('luminix.marketing_engine', true) = 'on')
      WITH CHECK (clinic_id = luminix.current_clinic_id()
        OR current_setting('luminix.marketing_engine', true) = 'on')$p$, t);
    EXECUTE format('CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.%I FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move()', t);
    EXECUTE format('REVOKE ALL ON luminix.%I FROM PUBLIC', t);
  END LOOP;
END $$;
CREATE TRIGGER audit_change AFTER INSERT OR DELETE ON luminix.marketing_campaigns
  FOR EACH ROW EXECUTE FUNCTION luminix.audit_change();

-- The signed-in member, if the current clinic matches and they may manage marketing.
CREATE FUNCTION luminix.marketing_member(p_clinic uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT a.membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'marketing:manage') a;
  IF v_member IS NULL THEN RAISE EXCEPTION 'Clinic access denied' USING ERRCODE = '42501'; END IF;
  RETURN v_member;
END $$;
REVOKE ALL ON FUNCTION luminix.marketing_member(uuid) FROM PUBLIC;

CREATE FUNCTION luminix.save_marketing_visual(p_clinic uuid, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  v_member := luminix.marketing_member(p_clinic);
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid identity' USING ERRCODE = '22023';
  END IF;
  INSERT INTO luminix.marketing_brand (clinic_id, visual, updated_by_membership_id)
    VALUES (p_clinic, p_data, v_member)
  ON CONFLICT (clinic_id) DO UPDATE SET visual = EXCLUDED.visual,
    updated_by_membership_id = v_member, updated_at = now();
END $$;

-- Queues generations for a campaign after checking every cap, all under one global lock.
-- p_items: [{id, format, mode, reserveUsd}]. p_limits: {globalDayUsd, globalMonthUsd,
-- clinicMonthUsd, clinicMonthImages}. Items that already exist are skipped (safe to repeat).
CREATE FUNCTION luminix.marketing_enqueue(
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
  IF (SELECT count(*) FROM luminix.marketing_ai_queue
       WHERE clinic_id = p_clinic AND NOT failed AND created_at >= date_trunc('month', now()))
     + v_count > (p_limits->>'clinicMonthImages')::integer THEN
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
REVOKE ALL ON FUNCTION luminix.marketing_enqueue(uuid, uuid, jsonb, jsonb) FROM PUBLIC;

-- Returns the campaign id: an existing one when the request key was already used.
CREATE FUNCTION luminix.create_marketing_campaign(
  p_clinic uuid, p_campaign uuid, p_request_key uuid, p_data jsonb, p_items jsonb, p_limits jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_id uuid;
BEGIN
  v_member := luminix.marketing_member(p_clinic);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_clinic::text || ':ai:' || p_request_key::text, 0));
  SELECT id INTO v_id FROM luminix.marketing_campaigns
   WHERE clinic_id = p_clinic AND request_key = p_request_key;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO luminix.marketing_campaigns
      (id, clinic_id, request_key, title, kind, brief, created_by_membership_id)
    VALUES (p_campaign, p_clinic, p_request_key, left(btrim(p_data->>'title'), 120),
      p_data->>'kind', p_data->'brief', v_member);
  PERFORM luminix.marketing_enqueue(p_clinic, p_campaign, p_items, p_limits);
  RETURN p_campaign;
END $$;

-- More materials for an existing campaign (same concept).
CREATE FUNCTION luminix.add_marketing_materials(
  p_clinic uuid, p_campaign uuid, p_items jsonb, p_limits jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  PERFORM 1 FROM luminix.marketing_campaigns WHERE clinic_id = p_clinic AND id = p_campaign;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  IF (SELECT count(*) FROM luminix.marketing_generations
       WHERE clinic_id = p_clinic AND campaign_id = p_campaign) >= 16 THEN
    RAISE EXCEPTION 'Marketing campaign full' USING ERRCODE = '55000';
  END IF;
  PERFORM luminix.marketing_enqueue(p_clinic, p_campaign, p_items, p_limits);
END $$;

-- Engine only: takes the oldest pending generation whose lease is free. A job that died three
-- times is closed as failed instead of looping.
CREATE FUNCTION luminix.claim_marketing_generation(p_seconds integer)
RETURNS TABLE (clinic_id uuid, generation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_job record;
BEGIN
  PERFORM set_config('luminix.marketing_engine', 'on', true);
  LOOP
    SELECT q.generation_id, q.clinic_id, q.attempts INTO v_job FROM luminix.marketing_ai_queue q
     WHERE NOT q.done AND (q.lease_until IS NULL OR q.lease_until < now())
     ORDER BY q.created_at LIMIT 1 FOR UPDATE SKIP LOCKED;
    EXIT WHEN NOT FOUND;
    IF v_job.attempts >= 3 THEN
      UPDATE luminix.marketing_ai_queue q SET done = true, failed = true, reserved_usd = 0
       WHERE q.generation_id = v_job.generation_id;
      PERFORM set_config('luminix.clinic_id', v_job.clinic_id::text, true);
      UPDATE luminix.marketing_generations g
         SET status = 'failed', error_code = 'interrupted', updated_at = now()
       WHERE g.id = v_job.generation_id;
      CONTINUE;
    END IF;
    UPDATE luminix.marketing_ai_queue q
       SET attempts = q.attempts + 1, lease_until = now() + make_interval(secs => p_seconds)
     WHERE q.generation_id = v_job.generation_id;
    clinic_id := v_job.clinic_id;
    generation_id := v_job.generation_id;
    RETURN NEXT;
    EXIT;
  END LOOP;
  PERFORM set_config('luminix.marketing_engine', 'off', true);
END $$;

-- Engine only: saves progress of one generation of the current clinic and renews its lease.
-- A final status closes the queue entry and releases the reservation.
CREATE FUNCTION luminix.marketing_engine_save(p_clinic uuid, p_generation uuid, p_patch jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_status text;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  UPDATE luminix.marketing_generations g SET
    status = coalesce(p_patch->>'status', g.status),
    mode = coalesce(p_patch->>'mode', g.mode),
    family = coalesce(p_patch->>'family', g.family),
    direction = coalesce(p_patch->'direction', g.direction),
    composition = coalesce(p_patch->'composition', g.composition),
    prompt = coalesce(left(p_patch->>'prompt', 12000), g.prompt),
    reference_ids = CASE WHEN p_patch ? 'references'
      THEN ARRAY(SELECT jsonb_array_elements_text(p_patch->'references')) ELSE g.reference_ids END,
    models = g.models || coalesce(p_patch->'models', '{}'::jsonb),
    quality = coalesce(p_patch->'quality', g.quality),
    base_key = CASE WHEN p_patch ? 'baseKey' THEN p_patch->>'baseKey' ELSE g.base_key END,
    final_key = coalesce(p_patch->>'finalKey', g.final_key),
    thumb_key = coalesce(p_patch->>'thumbKey', g.thumb_key),
    retries = coalesce((p_patch->>'retries')::integer, g.retries),
    error_code = CASE WHEN p_patch ? 'errorCode' THEN p_patch->>'errorCode' ELSE g.error_code END,
    updated_at = now()
  WHERE g.clinic_id = p_clinic AND g.id = p_generation
  RETURNING g.status INTO v_status;
  IF v_status IS NULL THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  IF p_patch ? 'concept' THEN
    UPDATE luminix.marketing_campaigns c SET concept = p_patch->'concept', updated_at = now()
      FROM luminix.marketing_generations g
     WHERE g.clinic_id = p_clinic AND g.id = p_generation
       AND c.clinic_id = p_clinic AND c.id = g.campaign_id AND c.concept IS NULL;
  END IF;
  UPDATE luminix.marketing_ai_queue q SET
    done = v_status IN ('ready', 'attention', 'failed'),
    failed = v_status = 'failed',
    reserved_usd = CASE WHEN v_status IN ('ready', 'attention', 'failed') THEN 0 ELSE q.reserved_usd END,
    lease_until = CASE WHEN p_patch ? 'releaseSeconds'
      THEN now() + make_interval(secs => (p_patch->>'releaseSeconds')::integer)
      ELSE now() + interval '8 minutes' END
  WHERE q.clinic_id = p_clinic AND q.generation_id = p_generation AND NOT q.done;
END $$;

-- Engine only: the finished piece enters the creative library as an AI draft.
CREATE FUNCTION luminix.marketing_engine_publish(p_clinic uuid, p_generation uuid, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_format text;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT c.created_by_membership_id, g.format INTO v_member, v_format
    FROM luminix.marketing_generations g
    JOIN luminix.marketing_campaigns c ON c.clinic_id = g.clinic_id AND c.id = g.campaign_id
   WHERE g.clinic_id = p_clinic AND g.id = p_generation;
  IF v_member IS NULL THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO luminix.marketing_creatives (id, clinic_id, title, kind, source, status, caption,
      hashtags, variables, created_by_membership_id)
    VALUES (p_generation, p_clinic, left(btrim(p_data->>'title'), 120),
      CASE WHEN v_format = 'story' THEN 'story' ELSE 'image' END, 'ai', 'draft',
      left(coalesce(p_data->>'caption', ''), 2200),
      luminix.marketing_text_list(p_data->'hashtags', 30, 60),
      jsonb_build_object('ia.geracao', p_generation::text), v_member)
  ON CONFLICT (id) DO NOTHING;
  UPDATE luminix.marketing_generations SET creative_id = p_generation
   WHERE clinic_id = p_clinic AND id = p_generation
     AND EXISTS (SELECT 1 FROM luminix.marketing_creatives m
                  WHERE m.clinic_id = p_clinic AND m.id = p_generation);
END $$;

CREATE FUNCTION luminix.record_marketing_usage(p_clinic uuid, p_generation uuid, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  INSERT INTO luminix.marketing_ai_usage (clinic_id, generation_id, purpose, model, input_tokens,
      image_input_tokens, output_tokens, cost_usd)
    VALUES (p_clinic, p_generation, p_data->>'purpose', p_data->>'model',
      coalesce((p_data->>'inputTokens')::integer, 0),
      coalesce((p_data->>'imageInputTokens')::integer, 0),
      coalesce((p_data->>'outputTokens')::integer, 0), (p_data->>'costUsd')::numeric);
  UPDATE luminix.marketing_generations SET cost_usd = cost_usd + (p_data->>'costUsd')::numeric
   WHERE clinic_id = p_clinic AND id = p_generation;
END $$;

-- Small synchronous calls (captions): same caps, checked before spending.
CREATE FUNCTION luminix.marketing_check_budget(p_clinic uuid, p_amount numeric, p_limits jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  PERFORM set_config('luminix.marketing_engine', 'on', true);
  IF coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
                WHERE created_at >= date_trunc('day', now())), 0) + p_amount
       > (p_limits->>'globalDayUsd')::numeric
    OR coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
                WHERE created_at >= date_trunc('month', now())), 0) + p_amount
       > (p_limits->>'globalMonthUsd')::numeric THEN
    RAISE EXCEPTION 'Marketing global limit' USING ERRCODE = '55000';
  END IF;
  IF coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
                WHERE clinic_id = p_clinic AND created_at >= date_trunc('month', now())), 0)
       + p_amount > (p_limits->>'clinicMonthUsd')::numeric THEN
    RAISE EXCEPTION 'Marketing clinic limit' USING ERRCODE = '55000';
  END IF;
  PERFORM set_config('luminix.marketing_engine', 'off', true);
END $$;

-- This clinic's consumption in the month (no global figures).
CREATE FUNCTION luminix.marketing_clinic_usage(p_clinic uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object(
    'costUsd', coalesce((SELECT sum(cost_usd) FROM luminix.marketing_ai_usage
      WHERE clinic_id = p_clinic AND created_at >= date_trunc('month', now())), 0),
    'images', (SELECT count(*) FROM luminix.marketing_ai_queue
      WHERE clinic_id = p_clinic AND NOT failed AND created_at >= date_trunc('month', now())));
END $$;

-- Owner edit of texts/colors: new final image over the same paid base. p_version guards
-- against two edits overwriting each other.
CREATE FUNCTION luminix.save_marketing_composition(
  p_clinic uuid, p_generation uuid, p_version integer, p_data jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  UPDATE luminix.marketing_generations SET
    composition = p_data->'composition',
    final_key = p_data->>'finalKey', thumb_key = p_data->>'thumbKey',
    version = version + 1, updated_at = now()
  WHERE clinic_id = p_clinic AND id = p_generation AND version = p_version
    AND status IN ('ready', 'attention');
  IF NOT FOUND THEN RAISE EXCEPTION 'Piece changed; reload' USING ERRCODE = '55000'; END IF;
END $$;

CREATE FUNCTION luminix.save_marketing_feedback(p_clinic uuid, p_generation uuid, p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid;
BEGIN
  v_member := luminix.marketing_member(p_clinic);
  PERFORM 1 FROM luminix.marketing_generations WHERE clinic_id = p_clinic AND id = p_generation;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO luminix.marketing_feedback (clinic_id, generation_id, membership_id, rating, tags, comment)
    VALUES (p_clinic, p_generation, v_member, (p_data->>'rating')::smallint,
      luminix.marketing_text_list(p_data->'tags', 8, 40), coalesce(btrim(p_data->>'comment'), ''))
  ON CONFLICT (clinic_id, generation_id, membership_id) DO UPDATE SET rating = EXCLUDED.rating,
    tags = EXCLUDED.tags, comment = EXCLUDED.comment, updated_at = now();
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'save_marketing_visual(uuid, jsonb)',
    'marketing_check_budget(uuid, numeric, jsonb)',
    'create_marketing_campaign(uuid, uuid, uuid, jsonb, jsonb, jsonb)',
    'add_marketing_materials(uuid, uuid, jsonb, jsonb)',
    'claim_marketing_generation(integer)',
    'marketing_engine_save(uuid, uuid, jsonb)',
    'marketing_engine_publish(uuid, uuid, jsonb)',
    'record_marketing_usage(uuid, uuid, jsonb)',
    'marketing_clinic_usage(uuid)',
    'save_marketing_composition(uuid, uuid, integer, jsonb)',
    'save_marketing_feedback(uuid, uuid, jsonb)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION luminix.' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION luminix.' || f || ' TO luminix_api';
  END LOOP;
END $$;
