-- "Cliente pede, você confirma" passa a valer no espaço: o pedido fica aguardando até a equipe
-- aprovar. "Depende de aparelho ou sala" só limita os dias: a reserva já nasce confirmada.
DO $do$
DECLARE r record; v_def text;
BEGIN
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'luminix' AND p.prosrc LIKE '%v_mode = ''instant''%'
  LOOP
    EXECUTE replace(pg_get_functiondef(r.oid), 'v_mode = ''instant''', 'v_mode <> ''request''');
  END LOOP;

  -- A dona precisa saber que aquele aviso pede uma resposta.
  v_def := pg_get_functiondef('luminix.queue_appointment_push()'::regprocedure);
  IF position('v_title := ''📅 Novo agendamento'';' IN v_def) = 0 THEN
    RAISE EXCEPTION 'queue_appointment_push changed';
  END IF;
  EXECUTE replace(v_def, 'v_title := ''📅 Novo agendamento'';',
    'v_title := CASE WHEN EXISTS (SELECT 1 FROM luminix.services s WHERE s.clinic_id = NEW.clinic_id'
    || ' AND s.id = NEW.service_id AND s.booking_mode = ''request'')'
    || ' THEN ''🙋 Pedido para aprovar'' ELSE ''📅 Novo agendamento'' END;');
END $do$;

-- Aprovado na Agenda: a cliente recebe o aviso no app (em domicílio já existia).
CREATE FUNCTION luminix.queue_request_approved_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.at_home OR NEW.booking_source IS DISTINCT FROM 'client'
     OR nullif(current_setting('luminix.identity_id', true), '') IS NULL THEN RETURN NEW; END IF;
  INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
  SELECT NEW.clinic_id, 'client', 'bookings', p.identity_id, '✅ Horário aprovado',
         s.name || ' · ' || to_char(NEW.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
           || ' · ' || cl.name, '/cliente/agenda'
    FROM luminix.services s
    JOIN luminix.clinics cl ON cl.id = s.clinic_id
    JOIN luminix.clinic_clients cc ON cc.clinic_id = s.clinic_id AND cc.id = NEW.clinic_client_id
    JOIN luminix.client_profiles p ON p.id = cc.client_profile_id
   WHERE s.clinic_id = NEW.clinic_id AND s.id = NEW.service_id AND s.booking_mode = 'request'
     AND p.identity_id IS NOT NULL
     AND p.identity_id::text <> current_setting('luminix.identity_id', true);
  RETURN NEW;
END $$;
CREATE TRIGGER queue_request_approved_push AFTER UPDATE OF status ON luminix.appointments
  FOR EACH ROW WHEN (OLD.status = 'scheduled' AND NEW.status = 'confirmed')
  EXECUTE FUNCTION luminix.queue_request_approved_push();
