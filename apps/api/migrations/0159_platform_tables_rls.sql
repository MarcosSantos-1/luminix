-- Tabelas do painel da Kommite não pertencem a um espaço: ficam com RLS ligado e sem política,
-- então só as funções SECURITY DEFINER (dono com BYPASSRLS) leem e escrevem nelas.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_admins', 'platform_heartbeats', 'platform_announcements',
    'platform_settings', 'platform_goals', 'platform_alerts', 'platform_feedback'] LOOP
    EXECUTE format('ALTER TABLE luminix.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE luminix.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
