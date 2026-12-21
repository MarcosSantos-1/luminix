-- Lembrete de manutenção: cada serviço pode dizer em quantos dias a cliente deve voltar (unhas 21,
-- depilação 30, corte 45...). Passado esse prazo do último atendimento concluído daquele serviço,
-- sem nenhum horário marcado, a cliente recebe uma mensagem no WhatsApp com o botão Agendar.
-- O número oficial é um só para todos os espaços e tem limite diário de conversas: há teto por
-- espaço (10 em 24 h) e um teto geral passado pelo worker.
ALTER TABLE luminix.services ADD COLUMN maintenance_days integer
  CHECK (maintenance_days IS NULL OR maintenance_days BETWEEN 7 AND 365);

-- Prazo sugerido pelo nome do serviço. A ordem importa (lash lifting antes de cílios etc.).
CREATE FUNCTION luminix.default_maintenance_days(p_name text) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN n ~ '(lifting|permanente de c[ií]lio)' THEN 45
    WHEN n ~ '(unha|manicure|pedicure|esmalta|alongamento|fibra de vidro|blindagem|nail|gel)' THEN 21
    WHEN n ~ '(c[ií]lio|lash|fio a fio|volume russo)' THEN 21
    WHEN n ~ '(sobrancelha|brow|henna)' THEN 21
    WHEN n ~ '(laser)' THEN 30
    WHEN n ~ '(depila|cera|virilha|bu[çc]o|axila|perna)' THEN 30
    WHEN n ~ '(barba)' THEN 15
    WHEN n ~ '(progressiva|alisamento|selagem|botox capilar|relaxamento)' THEN 90
    WHEN n ~ '(mecha|luzes|balayage|iluminad|platinad)' THEN 90
    WHEN n ~ '(colora[çc][ãa]o|tintura|raiz|retoque|tonaliza)' THEN 30
    WHEN n ~ '(corte|degrad|fade)' THEN 45
    WHEN n ~ '(limpeza de pele)' THEN 30
    ELSE NULL END
  FROM (SELECT lower(coalesce(p_name, '')) AS n) x
$$;

UPDATE luminix.services SET maintenance_days = luminix.default_maintenance_days(name)
 WHERE maintenance_days IS NULL AND NOT is_evaluation;

-- Serviço novo já nasce com o prazo sugerido; a gestora muda ou desliga em Serviços → Editar.
CREATE FUNCTION luminix.services_default_maintenance() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.maintenance_days IS NULL THEN
    NEW.maintenance_days := luminix.default_maintenance_days(NEW.name);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER services_default_maintenance BEFORE INSERT ON luminix.services
  FOR EACH ROW EXECUTE FUNCTION luminix.services_default_maintenance();

CREATE FUNCTION luminix.set_service_maintenance(p_clinic uuid, p_service uuid, p_days integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR (p_days IS NOT NULL AND p_days NOT BETWEEN 7 AND 365) THEN
    RAISE EXCEPTION 'Invalid maintenance' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'service:manage');
  UPDATE luminix.services SET maintenance_days = p_days
    WHERE clinic_id = p_clinic AND id = p_service;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service not found' USING ERRCODE = '22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.set_service_maintenance(uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_service_maintenance(uuid, uuid, integer) TO luminix_api;

-- Um lembrete por atendimento e canal.
CREATE TABLE luminix.maintenance_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  client_id uuid NOT NULL,
  appointment_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (appointment_id, channel)
);
CREATE INDEX maintenance_messages_sent ON luminix.maintenance_messages (sent_at);
CREATE INDEX maintenance_messages_client ON luminix.maintenance_messages (clinic_id, client_id, sent_at);
ALTER TABLE luminix.maintenance_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.maintenance_messages FORCE ROW LEVEL SECURITY;
-- O worker conta os envios de todos os espaços para respeitar o limite do número compartilhado.
CREATE POLICY clinic_scope ON luminix.maintenance_messages
  USING (clinic_id = luminix.current_clinic_id()
    OR current_setting('luminix.birthday_worker', true) = 'on')
  WITH CHECK (clinic_id = luminix.current_clinic_id());
REVOKE ALL ON luminix.maintenance_messages FROM PUBLIC;

-- Quem está no prazo de manutenção hoje, num espaço. p_global = teto de envios em 24 h somando
-- todos os espaços (o número oficial é compartilhado).
CREATE FUNCTION luminix.maintenance_due(p_clinic uuid, p_global integer)
RETURNS TABLE (
  clinic_id uuid, client_id uuid, appointment_id uuid, client_name text, phone text,
  service_name text, days integer, clinic_name text, slug text, public_enabled boolean
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true); v_left integer;
BEGIN
  IF extract(hour FROM now() AT TIME ZONE 'America/Sao_Paulo') NOT BETWEEN 9 AND 19 THEN RETURN; END IF;
  PERFORM set_config('luminix.birthday_worker', 'on', true);
  SELECT greatest(0, coalesce(p_global, 0) - count(*)) INTO v_left
    FROM luminix.maintenance_messages m WHERE m.sent_at > now() - interval '24 hours';
  PERFORM set_config('luminix.birthday_worker', 'off', true);
  IF v_left = 0 THEN RETURN; END IF;
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  RETURN QUERY
  SELECT last.clinic_id, c.id, last.id, c.display_name, c.contact_phone, s.name, s.maintenance_days,
         cl.name, cl.slug, coalesce(p.public_enabled, false)
    FROM luminix.clinics cl
    JOIN luminix.clinic_clients c ON c.clinic_id = cl.id AND c.status = 'active'
    JOIN LATERAL (
      SELECT DISTINCT ON (a.service_id) a.id, a.clinic_id, a.service_id, a.starts_at
        FROM luminix.appointments a
       WHERE a.clinic_id = cl.id AND a.clinic_client_id = c.id AND a.status = 'completed'
       ORDER BY a.service_id, a.starts_at DESC
    ) last ON true
    JOIN luminix.services s ON s.clinic_id = cl.id AND s.id = last.service_id
     AND s.status = 'active' AND s.maintenance_days IS NOT NULL
    LEFT JOIN luminix.clinic_profiles p ON p.clinic_id = cl.id
   WHERE cl.id = p_clinic AND cl.status = 'active'
     AND c.contact_phone IS NOT NULL
     AND (c.whatsapp_opt_in_at IS NOT NULL OR c.marketing_opt_in)
     -- No prazo, sem pegar atendimentos antigos demais (o histórico não dispara tudo de uma vez).
     AND last.starts_at <= now() - make_interval(days => s.maintenance_days)
     AND last.starts_at > now() - make_interval(days => s.maintenance_days + 30)
     -- Já tem horário marcado: não precisa lembrar.
     AND NOT EXISTS (SELECT 1 FROM luminix.appointments f WHERE f.clinic_id = cl.id
       AND f.clinic_client_id = c.id AND f.status IN ('scheduled', 'confirmed')
       AND f.starts_at > now())
     AND NOT EXISTS (SELECT 1 FROM luminix.maintenance_messages m
       WHERE m.appointment_id = last.id AND m.channel = 'whatsapp')
     -- No máximo um lembrete por cliente a cada 7 dias, mesmo com vários serviços vencendo.
     AND NOT EXISTS (SELECT 1 FROM luminix.maintenance_messages m WHERE m.clinic_id = cl.id
       AND m.client_id = c.id AND m.sent_at > now() - interval '7 days')
   ORDER BY last.starts_at
   LIMIT least(v_left, greatest(0, 10 - (SELECT count(*) FROM luminix.maintenance_messages m
     WHERE m.clinic_id = p_clinic AND m.sent_at > now() - interval '24 hours')));
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
END $$;
REVOKE ALL ON FUNCTION luminix.maintenance_due(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.maintenance_due(uuid, integer) TO luminix_api;

CREATE FUNCTION luminix.claim_maintenance_message(p_clinic uuid, p_client uuid, p_appointment uuid, p_channel text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_previous text := current_setting('luminix.clinic_id', true); v_done integer;
BEGIN
  PERFORM set_config('luminix.clinic_id', p_clinic::text, true);
  INSERT INTO luminix.maintenance_messages (clinic_id, client_id, appointment_id, channel)
    SELECT p_clinic, p_client, a.id, p_channel FROM luminix.appointments a
     WHERE a.clinic_id = p_clinic AND a.id = p_appointment AND a.clinic_client_id = p_client
    ON CONFLICT (appointment_id, channel) DO NOTHING;
  GET DIAGNOSTICS v_done = ROW_COUNT;
  PERFORM set_config('luminix.clinic_id', coalesce(v_previous, ''), true);
  RETURN v_done = 1;
END $$;
REVOKE ALL ON FUNCTION luminix.claim_maintenance_message(uuid, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.claim_maintenance_message(uuid, uuid, uuid, text) TO luminix_api;
