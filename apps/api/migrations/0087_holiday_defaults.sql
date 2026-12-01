-- Feriados com resposta padrão. O cartão "Feriados" do onboarding (abre em feriados, com
-- horário próprio, ou não abre) vira uma data especial em cada feriado que cai num dia em que o
-- espaço abre: aberta no horário de feriados ou fechada. Essas datas ficam marcadas como
-- `holiday_default` até a gestora confirmar (ou mudar) na agenda; qualquer resposta manual
-- (save_schedule_override / save_professional_override) tira a marca.
--
-- Nada é cancelado aqui: um feriado que já tem agendamento ativo fica sem resposta padrão e
-- continua sendo perguntado na agenda (onde fechar passa pela confirmação de cancelamentos).

ALTER TABLE luminix.schedule_overrides
  ADD COLUMN holiday_default boolean NOT NULL DEFAULT false;
ALTER TABLE luminix.professional_schedule_overrides
  ADD COLUMN holiday_default boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION luminix.save_schedule_override(
  p_clinic uuid, p_date date, p_use_default boolean, p_is_available boolean,
  p_periods jsonb, p_reason text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'schedule:manage');
  IF p_use_default THEN
    DELETE FROM luminix.schedule_overrides WHERE clinic_id = p_clinic AND local_date = p_date;
    RETURN;
  END IF;
  INSERT INTO luminix.schedule_overrides (clinic_id, local_date, is_available, periods, reason)
  VALUES (p_clinic, p_date, p_is_available, p_periods, p_reason)
  ON CONFLICT (clinic_id, local_date) DO UPDATE SET
    is_available = EXCLUDED.is_available, periods = EXCLUDED.periods,
    reason = EXCLUDED.reason, holiday_default = false, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION luminix.save_professional_override(
  p_clinic uuid, p_professional uuid, p_date date, p_use_default boolean,
  p_is_available boolean, p_periods jsonb, p_reason text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_professional IS NULL
    OR p_date IS NULL THEN
    RAISE EXCEPTION 'Invalid override' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'schedule:manage');
  PERFORM 1 FROM luminix.professionals
    WHERE clinic_id = p_clinic AND id = p_professional AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid professional' USING ERRCODE = '22023'; END IF;
  IF p_use_default THEN
    DELETE FROM luminix.professional_schedule_overrides
      WHERE clinic_id = p_clinic AND professional_id = p_professional AND local_date = p_date;
    RETURN;
  END IF;
  INSERT INTO luminix.professional_schedule_overrides
      (clinic_id, professional_id, local_date, is_available, periods, reason)
    VALUES (p_clinic, p_professional, p_date, p_is_available, p_periods, nullif(btrim(p_reason), ''))
  ON CONFLICT (clinic_id, professional_id, local_date) DO UPDATE SET
    is_available = EXCLUDED.is_available, periods = EXCLUDED.periods,
    reason = EXCLUDED.reason, holiday_default = false, updated_at = now();
END $$;

-- p_holidays: [{ "date": "YYYY-MM-DD", "name": "Natal" }, ...] — the admin computes the list for
-- the clinic's city/state (apps/admin/lib/holidays.ts). The policy itself comes from the
-- onboarding answer stored on the server, never from the request. Returns how many dates
-- (space or professional) were created or changed.
CREATE OR REPLACE FUNCTION luminix.apply_holiday_defaults(p_clinic uuid, p_holidays jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_payload jsonb; v_policy jsonb; v_open boolean; v_periods jsonb; v_tz text; v_today date;
  v_item jsonb; v_date date; v_name text; v_reason text; v_existing luminix.schedule_overrides%ROWTYPE;
  v_schedule jsonb; v_person uuid; v_person_hours jsonb; v_person_open boolean;
  v_person_periods jsonb; v_person_existing luminix.professional_schedule_overrides%ROWTYPE;
  v_changed integer := 0;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'schedule:manage');
  IF jsonb_typeof(p_holidays) IS DISTINCT FROM 'array' OR jsonb_array_length(p_holidays) > 60 THEN
    RAISE EXCEPTION 'Invalid holidays' USING ERRCODE = '22023';
  END IF;

  SELECT payload INTO v_payload FROM luminix.onboarding_drafts WHERE clinic_id = p_clinic;
  v_policy := v_payload->'clinic'->'holidayHours';
  -- Clinics that never answered the holiday card keep the old behavior (only the question).
  IF jsonb_typeof(v_policy) IS DISTINCT FROM 'object' THEN RETURN 0; END IF;
  v_open := coalesce((v_policy->>'enabled')::boolean, false);
  v_periods := CASE WHEN v_open THEN luminix.business_day_to_periods(v_policy) ELSE '[]'::jsonb END;
  IF v_open AND (v_periods = '[]'::jsonb OR NOT luminix.valid_schedule_periods(v_periods)) THEN
    RETURN 0;
  END IF;

  SELECT coalesce((SELECT timezone FROM luminix.clinic_settings WHERE clinic_id = p_clinic),
    'America/Sao_Paulo') INTO v_tz;
  v_today := (now() AT TIME ZONE v_tz)::date;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_holidays) LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
      OR coalesce(v_item->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      OR length(btrim(coalesce(v_item->>'name', ''))) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'Invalid holidays' USING ERRCODE = '22023';
    END IF;
    v_date := (v_item->>'date')::date;
    v_name := btrim(v_item->>'name');
    v_reason := CASE WHEN v_open THEN v_name || ' (aberto)' ELSE v_name END;
    CONTINUE WHEN v_date < v_today OR v_date > v_today + 400;
    -- Only days the space would open need an answer.
    CONTINUE WHEN NOT coalesce((SELECT w.is_available FROM luminix.weekly_availability w
      WHERE w.clinic_id = p_clinic AND w.weekday = extract(dow FROM v_date)::int), false);
    -- Never touch a day with someone booked: it stays a question in the agenda.
    CONTINUE WHEN EXISTS (SELECT 1 FROM luminix.appointments a
      WHERE a.clinic_id = p_clinic AND a.status IN ('scheduled', 'confirmed')
        AND (a.starts_at AT TIME ZONE v_tz)::date = v_date);

    SELECT * INTO v_existing FROM luminix.schedule_overrides
      WHERE clinic_id = p_clinic AND local_date = v_date;
    -- A manual answer (or a special date the manager made) always wins.
    CONTINUE WHEN FOUND AND NOT v_existing.holiday_default;
    IF NOT FOUND OR v_existing.is_available IS DISTINCT FROM v_open
      OR v_existing.periods IS DISTINCT FROM v_periods
      OR v_existing.reason IS DISTINCT FROM v_reason THEN
      INSERT INTO luminix.schedule_overrides
          (clinic_id, local_date, is_available, periods, reason, holiday_default)
        VALUES (p_clinic, v_date, v_open, v_periods, v_reason, true)
      ON CONFLICT (clinic_id, local_date) DO UPDATE SET
        is_available = EXCLUDED.is_available, periods = EXCLUDED.periods,
        reason = EXCLUDED.reason, holiday_default = true, updated_at = now();
      v_changed := v_changed + 1;
    END IF;

    -- Each professional's own holiday card (onboarding "Horário de cada pessoa").
    FOR v_schedule IN SELECT value FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(v_payload->'professionalSchedules') = 'array'
          THEN v_payload->'professionalSchedules' ELSE '[]'::jsonb END) LOOP
      CONTINUE WHEN coalesce(v_schedule->>'professionalId', '') !~
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
      v_person := (v_schedule->>'professionalId')::uuid;
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM luminix.professionals p
        WHERE p.clinic_id = p_clinic AND p.id = v_person AND p.status = 'active' AND p.attends);
      SELECT * INTO v_person_existing FROM luminix.professional_schedule_overrides
        WHERE clinic_id = p_clinic AND professional_id = v_person AND local_date = v_date;
      CONTINUE WHEN FOUND AND NOT v_person_existing.holiday_default;
      v_person_hours := v_schedule->'holidayHours';
      v_person_open := jsonb_typeof(v_person_hours) = 'object'
        AND coalesce((v_person_hours->>'enabled')::boolean, false);
      v_person_periods := CASE WHEN v_person_open
        THEN luminix.business_day_to_periods(v_person_hours) ELSE '[]'::jsonb END;
      IF v_person_open AND (v_person_periods = '[]'::jsonb
        OR NOT luminix.valid_schedule_periods(v_person_periods)) THEN
        v_person_open := false;
        v_person_periods := '[]'::jsonb;
      END IF;
      -- Closed space, no card, or the same hours as the space: nothing of her own to add.
      IF NOT v_open OR jsonb_typeof(v_person_hours) IS DISTINCT FROM 'object'
        OR (v_person_open AND v_person_periods = v_periods) THEN
        IF v_person_existing.id IS NOT NULL THEN
          DELETE FROM luminix.professional_schedule_overrides WHERE id = v_person_existing.id;
          v_changed := v_changed + 1;
        END IF;
        CONTINUE;
      END IF;
      IF v_person_existing.id IS NULL OR v_person_existing.is_available IS DISTINCT FROM v_person_open
        OR v_person_existing.periods IS DISTINCT FROM v_person_periods THEN
        INSERT INTO luminix.professional_schedule_overrides
            (clinic_id, professional_id, local_date, is_available, periods, reason, holiday_default)
          VALUES (p_clinic, v_person, v_date, v_person_open, v_person_periods, v_name, true)
        ON CONFLICT (clinic_id, professional_id, local_date) DO UPDATE SET
          is_available = EXCLUDED.is_available, periods = EXCLUDED.periods,
          reason = EXCLUDED.reason, holiday_default = true, updated_at = now();
        v_changed := v_changed + 1;
      END IF;
    END LOOP;
  END LOOP;
  RETURN v_changed;
END $$;

REVOKE ALL ON FUNCTION luminix.apply_holiday_defaults(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.apply_holiday_defaults(uuid, jsonb) TO luminix_api;
