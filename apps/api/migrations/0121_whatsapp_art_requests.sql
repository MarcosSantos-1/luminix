-- Criar arte e banner pela conversa da dona do espaço (ADR-052 §8).
-- A conversa usa os mesmos passos temporários do agendamento (0120). O pedido feito pelo WhatsApp
-- fica marcado para a peça pronta voltar por lá; o telefone não é guardado (é lido do perfil na
-- hora de enviar).

ALTER TABLE luminix.whatsapp_chats DROP CONSTRAINT whatsapp_chats_step_check;
ALTER TABLE luminix.whatsapp_chats ADD CONSTRAINT whatsapp_chats_step_check CHECK (step IN
  ('space', 'service', 'day', 'time', 'confirm',
   'art_space', 'art_kind', 'art_about', 'art_rental', 'art_confirm'));

CREATE TABLE luminix.whatsapp_art_requests (
  clinic_id uuid NOT NULL,
  generation_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (clinic_id, generation_id),
  FOREIGN KEY (clinic_id, generation_id) REFERENCES luminix.marketing_generations(clinic_id, id)
);
REVOKE ALL ON luminix.whatsapp_art_requests FROM PUBLIC, luminix_api;
GRANT SELECT ON luminix.whatsapp_art_requests TO luminix_api;
ALTER TABLE luminix.whatsapp_art_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.whatsapp_art_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.whatsapp_art_requests
  USING (clinic_id = luminix.current_clinic_id()) WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.whatsapp_art_requests
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();

CREATE FUNCTION luminix.request_whatsapp_art(p_clinic uuid, p_generation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.marketing_member(p_clinic);
  INSERT INTO luminix.whatsapp_art_requests (clinic_id, generation_id)
    VALUES (p_clinic, p_generation) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION luminix.request_whatsapp_art(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.request_whatsapp_art(uuid, uuid) TO luminix_api;
