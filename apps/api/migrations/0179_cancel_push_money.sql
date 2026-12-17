-- Staff push when the client cancels: says what happens with the deposit she already paid and
-- what the team must do (Pix to the space is returned by hand; the app payment is refunded by Stripe).
CREATE OR REPLACE FUNCTION luminix.money_text(p_cents integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT 'R$ ' || replace(to_char(p_cents / 100.0, 'FM999999990.00'), '.', ',')
$$;
REVOKE ALL ON FUNCTION luminix.money_text(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.money_text(integer) TO luminix_api;

CREATE OR REPLACE FUNCTION luminix.queue_appointment_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor uuid := nullif(current_setting('luminix.identity_id', true), '')::uuid;
  v_client_identity uuid; v_client text; v_service text; v_clinic text; v_when text;
  v_by_client boolean; v_cat text; v_title text; v_body text;
  v_paid integer; v_cap integer; v_pct integer; v_back integer;
BEGIN
  SELECT p.identity_id, cc.display_name INTO v_client_identity, v_client
    FROM luminix.clinic_clients cc
    LEFT JOIN luminix.client_profiles p ON p.id = cc.client_profile_id
   WHERE cc.clinic_id = NEW.clinic_id AND cc.id = NEW.clinic_client_id;
  SELECT name INTO v_service FROM luminix.services WHERE clinic_id = NEW.clinic_id AND id = NEW.service_id;
  SELECT name INTO v_clinic FROM luminix.clinics WHERE id = NEW.clinic_id;
  v_when := to_char(NEW.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
  v_by_client := v_actor IS NOT NULL AND v_actor = v_client_identity;

  IF TG_OP = 'INSERT' THEN
    IF NEW.booking_source = 'client' THEN
      v_cat := 'bookings'; v_title := '📅 Novo agendamento';
      v_body := coalesce(v_client, 'Cliente') || ' · ' || v_service || ' · ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'bookings', v_client_identity, '✨ Horário marcado',
        v_service || ' · ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
    END IF;
  ELSIF NEW.status = 'canceled' AND OLD.status IS DISTINCT FROM 'canceled' THEN
    IF v_by_client THEN
      v_cat := 'cancellations'; v_title := '❌ Horário cancelado';
      v_body := coalesce(v_client, 'Cliente') || ' cancelou · ' || v_service || ' · ' || v_when;
      -- What happens with the money she already paid, and what the team has to do about it.
      IF NEW.deposit_status = 'confirmed' AND NEW.online_payment_status IS NULL
         AND coalesce(NEW.deposit_cents, 0) > 0 THEN
        IF NEW.deposit_return_cents IS NULL THEN
          v_body := v_body || '. Pela sua regra, o sinal de ' || luminix.money_text(NEW.deposit_cents)
            || ' pago por Pix fica com o espaço: nada a devolver.';
        ELSIF NEW.deposit_return_cents >= NEW.deposit_cents THEN
          v_body := v_body || '. Devolva o sinal de ' || luminix.money_text(NEW.deposit_cents)
            || ' por Pix (fora do app): o Luminix não devolve sozinho. Veja em Sinais para devolver.';
        ELSE
          v_body := v_body || '. Devolva ' || luminix.money_text(NEW.deposit_return_cents)
            || ' por Pix (fora do app); ' || luminix.money_text(NEW.deposit_cents - NEW.deposit_return_cents)
            || ' ficam com o espaço pela sua regra.';
        END IF;
      ELSE
        SELECT o.amount_cents, o.deposit_cap_cents, o.late_retention_percent
          INTO v_paid, v_cap, v_pct
          FROM luminix.online_payments o
         WHERE o.clinic_id = NEW.clinic_id AND o.appointment_id = NEW.id AND o.status = 'paid'
           AND o.kind <> 'package' AND o.refund_status IS NULL
         ORDER BY o.created_at DESC LIMIT 1;
        IF FOUND THEN
          v_back := CASE WHEN NEW.cancellation_origin = 'client_request'
            THEN v_paid - least(coalesce(v_cap, v_paid), round(v_paid * coalesce(v_pct, 0) / 100.0)::integer)
            ELSE v_paid END;
          v_body := v_body || CASE
            WHEN v_back <= 0 THEN '. Pela sua regra, os ' || luminix.money_text(v_paid)
              || ' pagos no app ficam com o espaço.'
            WHEN v_back >= v_paid THEN '. Os ' || luminix.money_text(v_paid)
              || ' pagos no app voltam para a cliente pelo estorno automático da Stripe.'
            ELSE '. Pelo estorno automático da Stripe voltam ' || luminix.money_text(v_back)
              || ' e ' || luminix.money_text(v_paid - v_back) || ' ficam com o espaço.' END;
        END IF;
      END IF;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'cancellations', v_client_identity, '❌ Horário cancelado',
        v_clinic || ' cancelou ' || v_service || ' de ' || v_when
          || coalesce('. ' || nullif(btrim(NEW.status_note), ''), ''), '/cliente/agenda');
    END IF;
  ELSIF NEW.status = 'confirmed' AND OLD.status = 'scheduled' AND NEW.at_home
        AND NEW.booking_source = 'client' AND NOT v_by_client AND v_client_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (NEW.clinic_id, 'client', 'bookings', v_client_identity, '🏠 Atendimento em casa aprovado',
      v_service || ' · ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
  ELSIF NEW.starts_at IS DISTINCT FROM OLD.starts_at AND NEW.status <> 'canceled' THEN
    IF v_by_client THEN
      v_cat := 'cancellations'; v_title := '🔁 Horário remarcado';
      v_body := coalesce(v_client, 'Cliente') || ' remarcou ' || v_service || ' para ' || v_when;
    ELSIF v_client_identity IS NOT NULL THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
      VALUES (NEW.clinic_id, 'client', 'cancellations', v_client_identity, '🔁 Horário remarcado',
        v_service || ' agora é ' || v_when || ' · ' || v_clinic, '/cliente/agenda');
    END IF;
  ELSIF NEW.client_confirmed_at IS NOT NULL AND OLD.client_confirmed_at IS NULL THEN
    v_cat := 'presence'; v_title := '✅ Presença confirmada';
    v_body := coalesce(v_client, 'Cliente') || ' · ' || v_service || ' · ' || v_when;
  ELSIF NEW.deposit_status = 'reported' AND OLD.deposit_status IS DISTINCT FROM 'reported' THEN
    v_cat := 'deposits'; v_title := '💰 Sinal para conferir';
    v_body := coalesce(v_client, 'Cliente') || ' avisou que pagou · ' || v_service || ' · ' || v_when || '. Confira o Pix.';
  ELSIF NEW.deposit_status = 'confirmed' AND OLD.deposit_status IS DISTINCT FROM 'confirmed'
    AND v_client_identity IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, identity_id, title, body, url)
    VALUES (NEW.clinic_id, 'client', 'deposits', v_client_identity, '💖 Sinal confirmado',
      v_service || ' · ' || v_when || ' está garantido. Até lá!', '/cliente/agenda');
  END IF;

  IF v_cat IS NOT NULL THEN
    INSERT INTO luminix.push_outbox (clinic_id, audience, category, title, body, url)
    VALUES (NEW.clinic_id, 'staff', v_cat, v_title, v_body, '/');
  END IF;
  RETURN NEW;
END $$;

-- A refund the app could not complete (Stripe refused or unavailable) warns the team.
CREATE OR REPLACE FUNCTION luminix.finish_refund(
  p_clinic uuid, p_payment uuid, p_refund text, p_ok boolean
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_pay luminix.online_payments%ROWTYPE; v_give integer; v_done integer; v_keep integer;
  v_client text; v_service text; v_when text;
BEGIN
  SELECT * INTO v_pay FROM luminix.online_payments
   WHERE clinic_id = p_clinic AND id = p_payment FOR UPDATE;
  IF NOT FOUND OR v_pay.refund_status IS DISTINCT FROM 'pending' THEN RETURN; END IF;
  IF NOT p_ok THEN
    UPDATE luminix.online_payments SET refund_status = 'failed'
     WHERE clinic_id = p_clinic AND id = p_payment;
    -- The team has to know: the client is waiting for money the app could not send back.
    SELECT cc.display_name, s.name,
           to_char(a.starts_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
      INTO v_client, v_service, v_when
      FROM luminix.appointments a
      JOIN luminix.clinic_clients cc ON cc.clinic_id = a.clinic_id AND cc.id = a.clinic_client_id
      JOIN luminix.services s ON s.clinic_id = a.clinic_id AND s.id = a.service_id
     WHERE a.clinic_id = p_clinic AND a.id = v_pay.appointment_id;
    IF FOUND THEN
      INSERT INTO luminix.push_outbox (clinic_id, audience, category, title, body, url)
      VALUES (p_clinic, 'staff', 'deposits', '⚠️ Estorno não concluído',
        coalesce(v_client, 'Cliente') || ' · ' || v_service || ' · ' || v_when || '. A Stripe não devolveu '
          || luminix.money_text(coalesce(v_pay.refund_cents, v_pay.amount_cents))
          || '. Abra o atendimento na agenda e toque em Tentar de novo.', '/');
    END IF;
    RETURN;
  END IF;
  v_give := least(coalesce(v_pay.refund_cents, v_pay.amount_cents),
    v_pay.amount_cents - v_pay.refunded_cents);
  v_done := v_pay.refunded_cents + v_give;
  v_keep := v_pay.amount_cents - v_done;
  UPDATE luminix.online_payments
     SET refund_status = CASE WHEN v_keep = 0 THEN 'refunded' ELSE 'partial' END,
         refund_id = p_refund, refunded_at = now(), refunded_cents = v_done
   WHERE clinic_id = p_clinic AND id = p_payment;
  IF v_keep = 0 THEN
    IF v_pay.finance_entry_id IS NOT NULL THEN
      UPDATE luminix.finance_entries SET status = 'void'
       WHERE clinic_id = p_clinic AND id = v_pay.finance_entry_id AND status = 'active';
    END IF;
    UPDATE luminix.appointments SET online_payment_status = 'refunded', updated_at = now()
     WHERE clinic_id = p_clinic AND id = v_pay.appointment_id
       AND online_payment_status IN ('paid', 'partially_refunded');
  ELSE
    IF v_pay.finance_entry_id IS NOT NULL THEN
      UPDATE luminix.finance_entries SET amount_cents = v_keep
       WHERE clinic_id = p_clinic AND id = v_pay.finance_entry_id AND status = 'active';
    END IF;
    UPDATE luminix.appointments SET online_payment_status = 'partially_refunded', updated_at = now()
     WHERE clinic_id = p_clinic AND id = v_pay.appointment_id
       AND online_payment_status = 'paid';
  END IF;
END $$;
