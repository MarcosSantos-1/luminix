-- "Primeiros passos": uma vez concluídos, ficam concluídos para o espaço, em qualquer aparelho.
-- Alguns passos (tela inicial, avisos, link enviado) só o aparelho sabe; a conclusão fica aqui.

ALTER TABLE luminix.clinics ADD COLUMN first_steps_done_at timestamptz;

CREATE FUNCTION luminix.mark_first_steps_done(p_clinic uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'settings:manage');
  UPDATE luminix.clinics SET first_steps_done_at = coalesce(first_steps_done_at, now())
   WHERE id = p_clinic;
END $$;
REVOKE ALL ON FUNCTION luminix.mark_first_steps_done(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.mark_first_steps_done(uuid) TO luminix_api;
