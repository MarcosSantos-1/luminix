-- 1. Pay settings per team member (Financeiro → Salários e comissões). Everything optional: the
--    clinic types only what it uses. The commission stays on professionals.commission_bps
--    (ADR of 0078); this table keeps the fixed part and how the person is hired.
-- 2. Anamnesis chosen by the space (ADR-030 revisão): level and up to 10 extra questions.

CREATE TABLE luminix.team_pay_settings (
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  professional_id uuid,
  membership_id uuid,
  salary_cents integer CHECK (salary_cents IS NULL OR salary_cents BETWEEN 0 AND 100000000),
  benefits_cents integer CHECK (benefits_cents IS NULL OR benefits_cents BETWEEN 0 AND 100000000),
  pay_day smallint CHECK (pay_day IS NULL OR pay_day BETWEEN 1 AND 31),
  contract text CHECK (contract IS NULL OR contract IN ('clt', 'pj', 'freelancer', 'partner', 'other')),
  note text CHECK (note IS NULL OR length(btrim(note)) BETWEEN 1 AND 240),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(professional_id, membership_id) = 1),
  PRIMARY KEY (clinic_id, id),
  FOREIGN KEY (clinic_id, professional_id) REFERENCES luminix.professionals(clinic_id, id),
  FOREIGN KEY (clinic_id, membership_id) REFERENCES luminix.clinic_memberships(clinic_id, id)
);
CREATE UNIQUE INDEX team_pay_settings_professional
  ON luminix.team_pay_settings (clinic_id, professional_id) WHERE professional_id IS NOT NULL;
CREATE UNIQUE INDEX team_pay_settings_membership
  ON luminix.team_pay_settings (clinic_id, membership_id) WHERE membership_id IS NOT NULL;

ALTER TABLE luminix.team_pay_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.team_pay_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.team_pay_settings
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.team_pay_settings
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON luminix.team_pay_settings
  FOR EACH ROW EXECUTE FUNCTION luminix.audit_change();
REVOKE ALL ON luminix.team_pay_settings FROM PUBLIC;
GRANT SELECT ON luminix.team_pay_settings TO luminix_api;

CREATE FUNCTION luminix.save_team_pay_settings(
  p_clinic uuid, p_recipient uuid, p_professional boolean, p_settings jsonb
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_rate integer;
BEGIN
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_recipient IS NULL
    OR p_professional IS NULL OR jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid pay settings' USING ERRCODE = '22023';
  END IF;
  IF p_professional THEN
    PERFORM 1 FROM luminix.professionals
     WHERE clinic_id = p_clinic AND id = p_recipient AND status = 'active' FOR UPDATE;
  ELSE
    PERFORM 1 FROM luminix.clinic_memberships
     WHERE clinic_id = p_clinic AND id = p_recipient AND status = 'active';
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pessoa indisponível.' USING ERRCODE = '55000';
  END IF;

  IF p_professional AND p_settings ? 'commissionBps' THEN
    v_rate := nullif(p_settings->>'commissionBps', '')::integer;
    IF v_rate IS NOT NULL AND v_rate NOT BETWEEN 0 AND 10000 THEN
      RAISE EXCEPTION 'Invalid commission' USING ERRCODE = '22023';
    END IF;
    UPDATE luminix.professionals SET commission_bps = nullif(v_rate, 0)
     WHERE clinic_id = p_clinic AND id = p_recipient;
  END IF;

  DELETE FROM luminix.team_pay_settings
   WHERE clinic_id = p_clinic
     AND ((p_professional AND professional_id = p_recipient)
       OR (NOT p_professional AND membership_id = p_recipient));
  INSERT INTO luminix.team_pay_settings
    (clinic_id, professional_id, membership_id, salary_cents, benefits_cents, pay_day, contract, note)
  VALUES (p_clinic, CASE WHEN p_professional THEN p_recipient END,
    CASE WHEN NOT p_professional THEN p_recipient END,
    nullif(p_settings->>'salaryCents', '')::integer,
    nullif(p_settings->>'benefitsCents', '')::integer,
    nullif(p_settings->>'payDay', '')::smallint,
    nullif(p_settings->>'contract', ''),
    nullif(btrim(coalesce(p_settings->>'note', '')), ''));
END $$;
REVOKE ALL ON FUNCTION luminix.save_team_pay_settings(uuid, uuid, boolean, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_team_pay_settings(uuid, uuid, boolean, jsonb) TO luminix_api;

-- Per person: photo, whether they manage, pay settings, the month in appointments and time off.
CREATE FUNCTION luminix.finance_team_details(p_clinic uuid, p_month date)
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
           coalesce(sum(a.price_cents) FILTER (WHERE a.status = 'completed'), 0) AS produced
      FROM luminix.appointments a, month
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

-- 2. Anamnesis settings ----------------------------------------------------------------------

-- [{id, label, kind: 'yesno'|'text', required}], id = letters only (it becomes an answer key).
ALTER TABLE luminix.clinic_profiles
  ADD COLUMN anamnesis_extra jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(anamnesis_extra) = 'array' AND jsonb_array_length(anamnesis_extra) <= 10);

-- The level the services suggest, ignoring the explicit choice (shown as "Automático" in the admin).
CREATE FUNCTION luminix.clinic_suggested_anamnesis_level(p_clinic uuid)
RETURNS smallint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT coalesce((SELECT max(CASE
      WHEN luminix.fold(coalesce(s.category, '') || ' ' || s.name)
        ~ '(estetic|facial|corporal|massag|massot|quiropr|harmoniz|biomed|peeling|laser|drenag|limpeza de pele|microagulh)'
        THEN 3
      WHEN luminix.fold(coalesce(s.category, '') || ' ' || s.name)
        ~ '(unha|manicure|pedicure|nail|sobrancel|cilio|depil|tatu|tattoo|piercing|micropig|lash|cera)'
        THEN 2
      ELSE 1 END)::smallint
     FROM luminix.services s WHERE s.clinic_id = p_clinic AND s.status = 'active'), 1::smallint)
$$;
REVOKE ALL ON FUNCTION luminix.clinic_suggested_anamnesis_level(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.clinic_suggested_anamnesis_level(uuid) TO luminix_api;

CREATE FUNCTION luminix.clinic_anamnesis_settings(p_clinic uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'level', p.anamnesis_level,
    'suggestedLevel', luminix.clinic_suggested_anamnesis_level(p_clinic),
    'effectiveLevel', luminix.clinic_anamnesis_level(p_clinic),
    'extra', coalesce(p.anamnesis_extra, '[]'::jsonb))
    FROM (SELECT p_clinic AS clinic_id) c
    LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = c.clinic_id
   WHERE p_clinic = luminix.current_clinic_id()
$$;
REVOKE ALL ON FUNCTION luminix.clinic_anamnesis_settings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.clinic_anamnesis_settings(uuid) TO luminix_api;

CREATE FUNCTION luminix.save_clinic_anamnesis_settings(p_clinic uuid, p_level smallint, p_extra jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_item jsonb;
BEGIN
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR (p_level IS NOT NULL AND p_level NOT BETWEEN 1 AND 3)
    OR jsonb_typeof(p_extra) IS DISTINCT FROM 'array' OR jsonb_array_length(p_extra) > 10 THEN
    RAISE EXCEPTION 'Invalid anamnesis settings' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_extra) LOOP
    IF jsonb_typeof(v_item) <> 'object'
      OR coalesce(v_item->>'id', '') !~ '^x[a-zA-Z]{4,20}$'
      OR length(btrim(coalesce(v_item->>'label', ''))) NOT BETWEEN 2 AND 160
      OR coalesce(v_item->>'kind', '') NOT IN ('yesno', 'text')
      OR jsonb_typeof(v_item->'required') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Invalid extra question' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  UPDATE luminix.clinic_profiles
     SET anamnesis_level = p_level, anamnesis_extra = p_extra
   WHERE clinic_id = p_clinic;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Complete onboarding first' USING ERRCODE = '22023';
  END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.save_clinic_anamnesis_settings(uuid, smallint, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.save_clinic_anamnesis_settings(uuid, smallint, jsonb) TO luminix_api;
