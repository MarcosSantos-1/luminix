-- Sinal pago de um pedido ainda não aprovado: o horário não está "garantido" antes da aprovação.
DO $do$
DECLARE v_def text; v_old text := 'v_service || '' · '' || v_when || '' está garantido. Até lá!''';
BEGIN
  v_def := pg_get_functiondef('luminix.queue_appointment_push()'::regprocedure);
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'queue_appointment_push changed';
  END IF;
  EXECUTE replace(v_def, v_old,
    'v_service || '' · '' || v_when || CASE WHEN NEW.status = ''scheduled'' AND NOT NEW.at_home'
    || ' AND EXISTS (SELECT 1 FROM luminix.services s WHERE s.clinic_id = NEW.clinic_id'
    || ' AND s.id = NEW.service_id AND s.booking_mode = ''request'')'
    || ' THEN ''. Agora é só o espaço confirmar o horário.'' ELSE '' está garantido. Até lá!'' END');
END $do$;
