-- Sinal por Pix (ADR-037): o dinheiro está com o espaço, então o Luminix não devolve sozinho.
-- Quando a regra manda devolver, o atendimento guarda quanto é devido até a equipe marcar que
-- devolveu. Sinal pelo app continua com o estorno automático (ADR-040).
ALTER TABLE luminix.appointments
  ADD COLUMN deposit_return_cents integer CHECK (deposit_return_cents IS NULL OR deposit_return_cents > 0),
  ADD COLUMN deposit_returned_at timestamptz,
  -- "Não localizei o Pix": a reserva continua; só volta a aguardar.
  ADD COLUMN deposit_disputed_at timestamptz;

CREATE INDEX appointments_deposit_to_return ON luminix.appointments (clinic_id, starts_at)
  WHERE deposit_return_cents IS NOT NULL AND deposit_returned_at IS NULL;

CREATE FUNCTION luminix.set_pix_deposit_return()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_percent integer := 0; v_notice integer; v_back integer;
BEGIN
  -- Already returned: the record does not change anymore.
  IF NEW.deposit_returned_at IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.status NOT IN ('canceled', 'no_show') OR NEW.deposit_status IS DISTINCT FROM 'confirmed'
    OR NEW.online_payment_status IS NOT NULL OR coalesce(NEW.deposit_cents, 0) <= 0 THEN
    NEW.deposit_return_cents := NULL;
    RETURN NEW;
  END IF;
  IF NEW.status = 'no_show' THEN
    SELECT coalesce(s.no_show_retention_percent, b.no_show_retention_percent, 0) INTO v_percent
      FROM luminix.booking_policies b
      LEFT JOIN luminix.services s ON s.clinic_id = b.clinic_id AND s.id = NEW.service_id
     WHERE b.clinic_id = NEW.clinic_id;
  ELSIF coalesce(NEW.cancellation_origin, 'clinic') NOT IN ('clinic', 'schedule_change') THEN
    -- Only a cancellation asked by the client, after the deadline, may keep part of it.
    v_notice := luminix.client_change_deadline_minutes(NEW.clinic_id, NEW.service_id);
    IF coalesce(NEW.canceled_at, now()) > NEW.starts_at - make_interval(mins => coalesce(v_notice, 0)) THEN
      SELECT coalesce(s.late_change_retention_percent, b.late_change_retention_percent, 0)
        INTO v_percent
        FROM luminix.booking_policies b
        LEFT JOIN luminix.services s ON s.clinic_id = b.clinic_id AND s.id = NEW.service_id
       WHERE b.clinic_id = NEW.clinic_id;
    END IF;
  END IF;
  v_back := NEW.deposit_cents - round(NEW.deposit_cents * coalesce(v_percent, 0) / 100.0)::integer;
  NEW.deposit_return_cents := CASE WHEN v_back > 0 THEN v_back END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.set_pix_deposit_return() FROM PUBLIC;
CREATE TRIGGER set_pix_deposit_return
  BEFORE UPDATE OF status, cancellation_origin ON luminix.appointments
  FOR EACH ROW EXECUTE FUNCTION luminix.set_pix_deposit_return();

CREATE FUNCTION luminix.staff_mark_deposit_returned(p_clinic uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_row luminix.appointments%ROWTYPE; v_client text;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  SELECT membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  SELECT * INTO v_row FROM luminix.appointments
   WHERE clinic_id = p_clinic AND id = p_appointment FOR UPDATE;
  IF NOT FOUND OR v_row.deposit_return_cents IS NULL THEN
    RAISE EXCEPTION 'Nada a devolver neste atendimento.' USING ERRCODE = '55000';
  END IF;
  IF v_row.deposit_returned_at IS NOT NULL THEN RETURN; END IF;
  SELECT display_name INTO v_client FROM luminix.clinic_clients
   WHERE clinic_id = p_clinic AND id = v_row.clinic_client_id;
  UPDATE luminix.appointments SET deposit_returned_at = now(), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment;
  -- No appointment link: the visit already holds the income entry of this deposit.
  INSERT INTO luminix.finance_entries
    (clinic_id, kind, amount_cents, occurred_on, description, category, method,
     created_by_membership_id)
  VALUES (p_clinic, 'expense', v_row.deposit_return_cents, luminix.clinic_today(),
    left('Devolução de sinal · ' || coalesce(v_client, 'Cliente'), 160), 'Atendimentos', 'pix',
    v_member);
END $$;
REVOKE ALL ON FUNCTION luminix.staff_mark_deposit_returned(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.staff_mark_deposit_returned(uuid, uuid) TO luminix_api;

-- "Não localizei": nada é cancelado. O sinal volta a aguardar e ainda pode ser confirmado.
CREATE FUNCTION luminix.staff_dispute_deposit(p_clinic uuid, p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() THEN
    RAISE EXCEPTION 'Invalid clinic' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'agenda:manage');
  UPDATE luminix.appointments
     SET deposit_status = 'awaiting', deposit_disputed_at = now(), updated_at = now()
   WHERE clinic_id = p_clinic AND id = p_appointment AND deposit_status = 'reported'
     AND status IN ('scheduled', 'confirmed');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Este sinal não está aguardando conferência.' USING ERRCODE = '55000';
  END IF;
END $$;
REVOKE ALL ON FUNCTION luminix.staff_dispute_deposit(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.staff_dispute_deposit(uuid, uuid) TO luminix_api;

-- Sinal próprio de um serviço (percentual ou valor fixo), escolhido já no cadastro.
CREATE FUNCTION luminix.persist_onboarding_service_deposit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed'
    AND jsonb_typeof(NEW.payload->'services') = 'array' THEN
    UPDATE luminix.services s
       SET deposit_percent_override = CASE WHEN item->>'depositMode' = 'percent'
             AND item->>'depositPercent' ~ '^([1-9][0-9]?|100)$'
             THEN (item->>'depositPercent')::integer END,
           deposit_fixed_cents = CASE WHEN item->>'depositMode' = 'fixed'
             AND item->>'depositCents' ~ '^[1-9][0-9]{0,7}$'
             THEN (item->>'depositCents')::integer END
      FROM jsonb_array_elements(NEW.payload->'services') item
     WHERE s.clinic_id = NEW.clinic_id AND s.name = btrim(item->>'name')
       AND item->>'depositMode' IN ('percent', 'fixed');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.persist_onboarding_service_deposit() FROM PUBLIC;
CREATE TRIGGER persist_onboarding_service_deposit AFTER UPDATE ON luminix.onboarding_drafts
  FOR EACH ROW EXECUTE FUNCTION luminix.persist_onboarding_service_deposit();

-- O site que nasce no cadastro: agendar, serviços e os contatos preenchidos, sem galeria.
CREATE OR REPLACE FUNCTION luminix.default_links_site() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT (coalesce(NEW.public_showcase, '{}'::jsonb) ? 'style') THEN
    NEW.public_showcase := coalesce(NEW.public_showcase, '{}'::jsonb) || jsonb_build_object(
      'style', 'links',
      'links', jsonb_build_array(
        jsonb_build_object('kind', 'booking', 'label', 'Agendar avaliação'),
        jsonb_build_object('kind', 'client', 'label', 'Acessar Minha área'),
        jsonb_build_object('kind', 'services', 'label', 'Serviços e valores'),
        jsonb_build_object('kind', 'whatsapp', 'label', 'Falar no WhatsApp'),
        jsonb_build_object('kind', 'instagram', 'label', 'Instagram'),
        jsonb_build_object('kind', 'facebook', 'label', 'Facebook'),
        jsonb_build_object('kind', 'website', 'label', 'Site'),
        jsonb_build_object('kind', 'location', 'label', 'Como chegar')));
  END IF;
  RETURN NEW;
END $$;
