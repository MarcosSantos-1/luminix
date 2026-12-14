-- When the support AI hands a chat to the team (ADR-051): a short pause (minutes, not the 12 hours of
-- a person typing on the phone) and an e-mail to the Kommite alert address, so nobody is left
-- talking to a silent number.
CREATE FUNCTION luminix.pause_whatsapp_chat(p_chat text, p_minutes integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO luminix.whatsapp_pauses(chat, paused_until)
  VALUES (p_chat, now() + make_interval(mins => least(greatest(p_minutes, 1), 720)))
  ON CONFLICT (chat) DO UPDATE SET paused_until = greatest(luminix.whatsapp_pauses.paused_until, excluded.paused_until)
$$;

CREATE FUNCTION luminix.support_alert_email() RETURNS text
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog AS $$
  SELECT value FROM luminix.platform_settings WHERE key = 'alert_email'
$$;

REVOKE ALL ON FUNCTION luminix.pause_whatsapp_chat(text, integer), luminix.support_alert_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.pause_whatsapp_chat(text, integer), luminix.support_alert_email() TO luminix_api;
