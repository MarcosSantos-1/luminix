-- O envio por WhatsApp (confirmações, lembretes, link da ficha) é como o Luminix funciona: vale
-- por padrão para toda cliente ativa com WhatsApp. Editar a ficha desligava o aceite sem querer.
UPDATE luminix.clinic_clients
  SET whatsapp_opt_in_at = now()
  WHERE whatsapp_opt_in_at IS NULL AND contact_phone IS NOT NULL AND status = 'active';
