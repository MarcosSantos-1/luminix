-- A fila devolvia os vouchers mais antigos, inclusive os já enviados, e o app só manda 3 por vez:
-- com 3 enviados nos últimos dias, nenhum voucher novo saía. A fila passa a ignorar o que já tem
-- registro de envio (mesma referência calculada em dispatch) e o voucher de serviço que não atende
-- o sexo da pessoa.
CREATE OR REPLACE FUNCTION luminix.voucher_messages_due(p_clinic uuid)
RETURNS TABLE (
  voucher_id uuid, client_name text, phone text, clinic_name text, discount_type text,
  discount_value integer, service_name text, expires_on date, note text
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true);
BEGIN
  IF extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo') NOT BETWEEN 8 AND 19 THEN RETURN; END IF;
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  RETURN QUERY
    SELECT v.id, c.display_name::text, c.contact_phone::text, cl.name::text, v.discount_type,
           v.discount_value, s.name::text, v.expires_on, v.note
      FROM luminix.client_vouchers v
      JOIN luminix.clinics cl ON cl.id = v.clinic_id AND cl.status = 'active'
      JOIN luminix.clinic_clients c ON c.clinic_id = v.clinic_id AND c.id = v.clinic_client_id
      LEFT JOIN luminix.services s ON s.clinic_id = v.clinic_id AND s.id = v.service_id
     WHERE v.clinic_id = p_clinic AND v.send_whatsapp AND v.appointment_id IS NULL
       AND v.created_at > now() - interval '3 days' AND v.expires_on >= luminix.clinic_today()
       AND c.status = 'active' AND c.contact_phone IS NOT NULL
       AND (coalesce(s.audience, 'all') = 'all' OR c.sex IS NULL
         OR (s.audience = 'women') = (c.sex = 'female'))
       AND NOT EXISTS (SELECT 1 FROM luminix.whatsapp_dispatches d
         WHERE d.reference = encode(sha256(convert_to(
           format('["%s","voucher:%s"]', p_clinic, v.id), 'UTF8')), 'hex'))
     ORDER BY v.created_at
     LIMIT 10;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;
