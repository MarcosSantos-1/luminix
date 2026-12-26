-- Painel da Kommite, parte 4: leads (com histórico), indicações com fechamento por pessoa, agenda,
-- lançamento, dinâmicas, conteúdo e notas (platform_items), e notificações web do painel.
-- Tabelas sem espaço: RLS ligado sem política, só funções que conferem o administrador.

CREATE TABLE luminix.platform_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_name text NOT NULL CHECK (length(trim(space_name)) BETWEEN 1 AND 160),
  contact_name text CHECK (length(contact_name) <= 120),
  assignee text CHECK (length(assignee) <= 120),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'replied', 'demo', 'registered', 'lost')),
  channel text NOT NULL DEFAULT 'direct'
    CHECK (channel IN ('direct', 'whatsapp', 'call', 'visit', 'ad', 'group', 'referral', 'site', 'other')),
  segment text CHECK (length(segment) <= 80),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  address text CHECK (length(address) <= 240),
  district text CHECK (length(district) <= 120),
  city text CHECK (length(city) <= 120),
  state text CHECK (length(state) <= 2),
  instagram text CHECK (length(instagram) <= 80),
  whatsapp text CHECK (length(whatsapp) <= 30),
  phone text CHECK (length(phone) <= 30),
  email text CHECK (length(email) <= 320),
  website text CHECK (length(website) <= 300),
  notes text CHECK (length(notes) <= 8000),
  next_contact_at timestamptz,
  last_contact_at timestamptz,
  do_not_contact boolean NOT NULL DEFAULT false,
  affiliate_id uuid REFERENCES luminix.platform_affiliates(id),
  clinic_id uuid REFERENCES luminix.clinics(id),
  registered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX platform_leads_clinic ON luminix.platform_leads (clinic_id) WHERE clinic_id IS NOT NULL;
CREATE INDEX platform_leads_next ON luminix.platform_leads (next_contact_at) WHERE next_contact_at IS NOT NULL;

CREATE TABLE luminix.platform_lead_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES luminix.platform_leads(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('note', 'whatsapp', 'instagram', 'call', 'email', 'visit', 'status')),
  body text CHECK (length(body) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_lead_events_lead ON luminix.platform_lead_events (lead_id, created_at DESC);

-- Itens internos simples. `data` guarda os campos próprios de cada tipo, validados na API.
CREATE TABLE luminix.platform_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('event', 'launch', 'campaign', 'post', 'invoice', 'app')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  status text NOT NULL CHECK (length(status) BETWEEN 1 AND 30),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 20000),
  starts_at timestamptz,
  ends_at timestamptz,
  clinic_id uuid REFERENCES luminix.clinics(id),
  lead_id uuid REFERENCES luminix.platform_leads(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at)
);
CREATE INDEX platform_items_kind ON luminix.platform_items (kind, starts_at);

-- Notificações do painel: a mesma linha é a caixa de entrada e a fila do push. `key` evita repetir.
CREATE TABLE luminix.platform_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (length(key) BETWEEN 1 AND 200),
  kind text NOT NULL CHECK (kind IN ('space', 'alert', 'goal', 'referral', 'lead', 'event')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  body text CHECK (length(body) <= 500),
  url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  pushed_at timestamptz,
  read_at timestamptz
);
CREATE INDEX platform_notifications_recent ON luminix.platform_notifications (created_at DESC);

-- Aparelhos do painel. Tabela própria: a push_subscriptions da equipe exige um espaço, e a conta
-- da Kommite não pode depender de nenhum.
CREATE TABLE luminix.platform_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL REFERENCES luminix.identities(id),
  endpoint text NOT NULL UNIQUE CHECK (endpoint ~ '^https://' AND length(endpoint) <= 2048),
  p256dh text NOT NULL CHECK (length(p256dh) <= 200),
  auth text NOT NULL CHECK (length(auth) <= 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE luminix.platform_admins ADD COLUMN muted text[] NOT NULL DEFAULT '{}'
  CHECK (muted <@ ARRAY['space', 'alert', 'goal', 'referral', 'lead', 'event']::text[]);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_leads', 'platform_lead_events', 'platform_items',
    'platform_notifications', 'platform_push_subscriptions'] LOOP
    EXECUTE format('REVOKE ALL ON luminix.%I FROM PUBLIC, luminix_api', t);
    EXECUTE format('ALTER TABLE luminix.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE luminix.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- Indicações
-- Amigo: R$ 100 (primeira mensalidade). Conhecido: R$ 50. Afiliado (partner): R$ 50, para o futuro.
ALTER TABLE luminix.platform_affiliates DROP CONSTRAINT platform_affiliates_kind_check;
ALTER TABLE luminix.platform_affiliates ADD CONSTRAINT platform_affiliates_kind_check
  CHECK (kind IN ('friend', 'acquaintance', 'partner'));
-- Uma indicação cancelada não prende o espaço: ele pode ser ligado à pessoa certa depois.
ALTER TABLE luminix.platform_referrals DROP CONSTRAINT platform_referrals_clinic_id_key;
CREATE UNIQUE INDEX platform_referrals_clinic ON luminix.platform_referrals (clinic_id)
  WHERE clinic_id IS NOT NULL AND status <> 'canceled';

-- O código passa a ser opcional no cadastro: sai do nome (JOAOSILVA, JOAOSILVA2…).
CREATE FUNCTION luminix.platform_next_affiliate_code(p_name text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_base text; v_code text; n integer := 1;
BEGIN
  v_base := left(regexp_replace(upper(translate(p_name,
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')), '[^A-Z0-9]', '', 'g'), 14);
  IF length(v_base) < 3 THEN v_base := left(v_base || 'KOM', 14); END IF;
  v_code := v_base;
  WHILE EXISTS (SELECT 1 FROM luminix.platform_affiliates WHERE code = v_code) LOOP
    n := n + 1;
    v_code := v_base || n;
  END LOOP;
  RETURN v_code;
END $$;

CREATE OR REPLACE FUNCTION luminix.platform_affiliate_save(p_identity uuid, p_id uuid, p_data jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid; v_code text := upper(nullif(trim(p_data->>'code'), ''));
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_affiliates (name, kind, code, email, phone, pix_key, reward_cents, active, notes)
    VALUES (p_data->>'name', p_data->>'kind',
      coalesce(v_code, luminix.platform_next_affiliate_code(p_data->>'name')), p_data->>'email', p_data->>'phone',
      p_data->>'pixKey', (p_data->>'rewardCents')::int, coalesce((p_data->>'active')::boolean, true), p_data->>'notes')
    RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_affiliates SET name = p_data->>'name', kind = p_data->>'kind',
      code = coalesce(v_code, code), email = p_data->>'email', phone = p_data->>'phone',
      pix_key = p_data->>'pixKey', reward_cents = (p_data->>'rewardCents')::int,
      active = coalesce((p_data->>'active')::boolean, true), notes = p_data->>'notes'
     WHERE id = p_id RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Affiliate not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

-- Fechamento: marca como pagas só as indicações conferidas na tela (p_ids) que ainda estão
-- "a pagar". Uma que qualificou nesse meio-tempo fica para o próximo fechamento.
CREATE FUNCTION luminix.platform_affiliate_pay(p_identity uuid, p_affiliate uuid, p_ids uuid[], p_note text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v jsonb;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  WITH paid AS (
    UPDATE luminix.platform_referrals SET status = 'paid', paid_at = now(),
           payment_note = coalesce(nullif(trim(p_note), ''), payment_note)
     WHERE affiliate_id = p_affiliate AND status = 'qualified' AND id = ANY (p_ids)
     RETURNING reward_cents
  )
  SELECT jsonb_build_object('count', count(*), 'totalCents', coalesce(sum(reward_cents), 0)) INTO v FROM paid;
  RETURN v;
END $$;

-- ---------------------------------------------------------------- Leads
CREATE FUNCTION luminix.platform_leads_list(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'spaceName', l.space_name,
      'contactName', l.contact_name, 'assignee', l.assignee, 'status', l.status, 'channel', l.channel,
      'segment', l.segment, 'priority', l.priority, 'address', l.address, 'district', l.district,
      'city', l.city, 'state', l.state, 'instagram', l.instagram, 'whatsapp', l.whatsapp,
      'phone', l.phone, 'email', l.email, 'website', l.website, 'notes', l.notes,
      'nextContactAt', l.next_contact_at, 'lastContactAt', l.last_contact_at,
      'doNotContact', l.do_not_contact, 'affiliateId', l.affiliate_id, 'affiliateName', a.name,
      'clinicId', l.clinic_id, 'clinicName', c.name, 'registeredAt', l.registered_at,
      'createdAt', l.created_at, 'updatedAt', l.updated_at) ORDER BY l.created_at DESC), '[]'::jsonb)
    FROM luminix.platform_leads l
    LEFT JOIN luminix.platform_affiliates a ON a.id = l.affiliate_id
    LEFT JOIN luminix.clinics c ON c.id = l.clinic_id);
END $$;

CREATE FUNCTION luminix.platform_lead_save(p_identity uuid, p_id uuid, p_data jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r luminix.platform_leads%ROWTYPE; v_old text;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NOT NULL THEN
    SELECT * INTO r FROM luminix.platform_leads WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found' USING ERRCODE = 'P0002'; END IF;
    v_old := r.status;
  END IF;
  r.space_name := trim(p_data->>'spaceName');
  r.contact_name := nullif(trim(p_data->>'contactName'), '');
  r.assignee := nullif(trim(p_data->>'assignee'), '');
  r.status := p_data->>'status';
  r.channel := p_data->>'channel';
  r.segment := nullif(trim(p_data->>'segment'), '');
  r.priority := coalesce(p_data->>'priority', 'medium');
  r.address := nullif(trim(p_data->>'address'), '');
  r.district := nullif(trim(p_data->>'district'), '');
  r.city := nullif(trim(p_data->>'city'), '');
  r.state := upper(nullif(trim(p_data->>'state'), ''));
  r.instagram := nullif(trim(p_data->>'instagram'), '');
  r.whatsapp := nullif(trim(p_data->>'whatsapp'), '');
  r.phone := nullif(trim(p_data->>'phone'), '');
  r.email := nullif(trim(p_data->>'email'), '');
  r.website := nullif(trim(p_data->>'website'), '');
  r.notes := nullif(p_data->>'notes', '');
  r.next_contact_at := (p_data->>'nextContactAt')::timestamptz;
  r.do_not_contact := coalesce((p_data->>'doNotContact')::boolean, false);
  r.affiliate_id := (p_data->>'affiliateId')::uuid;
  r.clinic_id := (p_data->>'clinicId')::uuid;
  -- Cadastrado, sem interesse ou "não chamar": o lembrete de retorno deixa de existir.
  IF r.status IN ('registered', 'lost') OR r.do_not_contact THEN r.next_contact_at := NULL; END IF;
  r.registered_at := CASE WHEN r.status = 'registered' THEN coalesce(r.registered_at, now()) END;

  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_leads (space_name, contact_name, assignee, status, channel, segment,
      priority, address, district, city, state, instagram, whatsapp, phone, email, website, notes,
      next_contact_at, do_not_contact, affiliate_id, clinic_id, registered_at)
    VALUES (r.space_name, r.contact_name, r.assignee, r.status, r.channel, r.segment, r.priority,
      r.address, r.district, r.city, r.state, r.instagram, r.whatsapp, r.phone, r.email, r.website,
      r.notes, r.next_contact_at, r.do_not_contact, r.affiliate_id, r.clinic_id, r.registered_at)
    RETURNING id INTO r.id;
  ELSE
    UPDATE luminix.platform_leads SET space_name = r.space_name, contact_name = r.contact_name,
      assignee = r.assignee, status = r.status, channel = r.channel, segment = r.segment,
      priority = r.priority, address = r.address, district = r.district, city = r.city, state = r.state,
      instagram = r.instagram, whatsapp = r.whatsapp, phone = r.phone, email = r.email,
      website = r.website, notes = r.notes, next_contact_at = r.next_contact_at,
      do_not_contact = r.do_not_contact, affiliate_id = r.affiliate_id, clinic_id = r.clinic_id,
      registered_at = r.registered_at, updated_at = now()
     WHERE id = p_id;
    IF v_old IS DISTINCT FROM r.status THEN
      INSERT INTO luminix.platform_lead_events (lead_id, kind, body) VALUES (p_id, 'status', r.status);
    END IF;
  END IF;
  -- Lead indicado que virou espaço: a indicação nasce ligada a quem indicou.
  IF r.affiliate_id IS NOT NULL AND r.clinic_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM luminix.platform_referrals WHERE clinic_id = r.clinic_id AND status <> 'canceled') THEN
    INSERT INTO luminix.platform_referrals (affiliate_id, clinic_id, lead_name, reward_cents)
    SELECT a.id, r.clinic_id, r.space_name, a.reward_cents
      FROM luminix.platform_affiliates a WHERE a.id = r.affiliate_id;
  END IF;
  RETURN r.id;
END $$;

CREATE FUNCTION luminix.platform_lead_delete(p_identity uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  DELETE FROM luminix.platform_leads WHERE id = p_id;
END $$;

CREATE FUNCTION luminix.platform_lead_events_list(p_identity uuid, p_lead uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'body', body,
      'createdAt', created_at) ORDER BY created_at DESC), '[]'::jsonb)
    FROM (SELECT * FROM luminix.platform_lead_events WHERE lead_id = p_lead
           ORDER BY created_at DESC LIMIT 200) e);
END $$;

-- Registra um contato ou uma anotação. Contato: atualiza "último contato" e tira de "novo".
CREATE FUNCTION luminix.platform_lead_event_add(p_identity uuid, p_lead uuid, p_kind text, p_body text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  PERFORM 1 FROM luminix.platform_leads WHERE id = p_lead FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO luminix.platform_lead_events (lead_id, kind, body)
  VALUES (p_lead, p_kind, nullif(trim(p_body), '')) RETURNING id INTO v_id;
  IF p_kind <> 'note' THEN
    UPDATE luminix.platform_leads SET last_contact_at = now(), updated_at = now(),
      status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END WHERE id = p_lead;
  END IF;
  RETURN v_id;
END $$;

-- ---------------------------------------------------------------- Itens
CREATE FUNCTION luminix.platform_items_list(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title,
      'status', i.status, 'data', i.data, 'startsAt', i.starts_at, 'endsAt', i.ends_at,
      'clinicId', i.clinic_id, 'clinicName', c.name, 'leadId', i.lead_id, 'leadName', l.space_name,
      'createdAt', i.created_at) ORDER BY i.starts_at NULLS LAST, i.created_at), '[]'::jsonb)
    FROM luminix.platform_items i
    LEFT JOIN luminix.clinics c ON c.id = i.clinic_id
    LEFT JOIN luminix.platform_leads l ON l.id = i.lead_id);
END $$;

CREATE FUNCTION luminix.platform_item_save(p_identity uuid, p_id uuid, p_data jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  IF p_id IS NULL THEN
    INSERT INTO luminix.platform_items (kind, title, status, data, starts_at, ends_at, clinic_id, lead_id)
    VALUES (p_data->>'kind', trim(p_data->>'title'), p_data->>'status', coalesce(p_data->'data', '{}'::jsonb),
      (p_data->>'startsAt')::timestamptz, (p_data->>'endsAt')::timestamptz,
      (p_data->>'clinicId')::uuid, (p_data->>'leadId')::uuid)
    RETURNING id INTO v_id;
  ELSE
    UPDATE luminix.platform_items SET title = trim(p_data->>'title'), status = p_data->>'status',
      data = coalesce(p_data->'data', '{}'::jsonb), starts_at = (p_data->>'startsAt')::timestamptz,
      ends_at = (p_data->>'endsAt')::timestamptz, clinic_id = (p_data->>'clinicId')::uuid,
      lead_id = (p_data->>'leadId')::uuid, updated_at = now()
     WHERE id = p_id AND kind = p_data->>'kind' RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Item not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION luminix.platform_item_delete(p_identity uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  DELETE FROM luminix.platform_items WHERE id = p_id;
END $$;

-- ---------------------------------------------------------------- Notificações
CREATE FUNCTION luminix.platform_notifications_list(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN jsonb_build_object(
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'title', title,
        'body', body, 'url', url, 'createdAt', created_at, 'readAt', read_at) ORDER BY created_at DESC), '[]'::jsonb)
      FROM (SELECT * FROM luminix.platform_notifications ORDER BY created_at DESC LIMIT 60) n),
    'unread', (SELECT count(*) FROM luminix.platform_notifications WHERE read_at IS NULL),
    'muted', (SELECT to_jsonb(muted) FROM luminix.platform_admins WHERE identity_id = p_identity),
    'devices', (SELECT count(*) FROM luminix.platform_push_subscriptions WHERE identity_id = p_identity));
END $$;

CREATE FUNCTION luminix.platform_notifications_read(p_identity uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  UPDATE luminix.platform_notifications SET read_at = now()
   WHERE read_at IS NULL AND (p_id IS NULL OR id = p_id);
END $$;

CREATE FUNCTION luminix.platform_notifications_mute(p_identity uuid, p_muted text[])
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  UPDATE luminix.platform_admins SET muted = coalesce(p_muted, '{}') WHERE identity_id = p_identity;
END $$;

CREATE FUNCTION luminix.platform_push_save(p_identity uuid, p_endpoint text, p_p256dh text, p_auth text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  INSERT INTO luminix.platform_push_subscriptions (identity_id, endpoint, p256dh, auth)
  VALUES (p_identity, p_endpoint, p_p256dh, p_auth)
  ON CONFLICT (endpoint) DO UPDATE SET identity_id = EXCLUDED.identity_id, p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth;
END $$;

CREATE FUNCTION luminix.platform_push_remove(p_identity uuid, p_endpoint text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  DELETE FROM luminix.platform_push_subscriptions WHERE identity_id = p_identity AND endpoint = p_endpoint;
END $$;

CREATE FUNCTION luminix.platform_push_devices(p_identity uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'endpoint', endpoint, 'p256dh', p256dh,
    'auth', auth)), '[]'::jsonb) FROM luminix.platform_push_subscriptions WHERE identity_id = p_identity);
END $$;

-- Worker: aparelho que o navegador já descartou (404/410).
CREATE FUNCTION luminix.platform_push_drop(p_id uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
  DELETE FROM luminix.platform_push_subscriptions WHERE id = p_id
$$;

-- Worker, a cada minuto: transforma o que aconteceu em notificações. Lê os fatos já gravados, sem
-- gatilho nas tabelas dos espaços: um erro aqui nunca atrapalha um cadastro ou um pagamento.
CREATE FUNCTION luminix.platform_collect_notifications()
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE n integer;
BEGIN
  INSERT INTO luminix.platform_notifications (key, kind, title, body, url)
  SELECT key, kind, left(title, 160), left(body, 500), url FROM (
    SELECT 'space:' || c.id AS key, 'space' AS kind, 'Novo espaço no Luminix' AS title,
           c.name || ' começou o cadastro.' AS body, '/painel?tab=spaces&id=' || c.id AS url
      FROM luminix.clinics c WHERE c.created_at > now() - interval '1 day' AND c.status <> 'archived'
    UNION ALL
    SELECT 'space-done:' || c.id, 'space', 'Cadastro concluído', c.name || ' terminou de configurar o espaço.',
           '/painel?tab=spaces&id=' || c.id
      FROM luminix.onboarding_drafts d JOIN luminix.clinics c ON c.id = d.clinic_id
     WHERE d.completed_at > now() - interval '1 day' AND c.status <> 'archived'
    UNION ALL
    SELECT 'alert:' || a.key || ':' || extract(epoch FROM a.opened_at)::bigint, 'alert', 'Alerta de saúde',
           coalesce(a.detail, a.key), '/painel?tab=health'
      FROM luminix.platform_alerts a WHERE a.firing AND a.opened_at > now() - interval '1 day'
    UNION ALL
    SELECT 'goal:' || g.id, 'goal', 'Meta atingida', g.label, '/painel?tab=goals'
      FROM luminix.platform_goals g WHERE g.reached_at > now() - interval '1 day'
    UNION ALL
    SELECT 'referral:' || r.id, 'referral', 'Indicação para pagar',
           a.name || ' tem a receber R$ ' || replace(to_char(r.reward_cents / 100.0, 'FM999990.00'), '.', ',')
             || ' por ' || coalesce(c.name, r.lead_name, 'um espaço') || '.', '/painel?tab=referrals'
      FROM luminix.platform_referrals r JOIN luminix.platform_affiliates a ON a.id = r.affiliate_id
      LEFT JOIN luminix.clinics c ON c.id = r.clinic_id
     WHERE r.status = 'qualified' AND r.qualified_at > now() - interval '1 day'
    UNION ALL
    SELECT 'lead:' || l.id || ':' || extract(epoch FROM l.next_contact_at)::bigint, 'lead',
           'Hora de chamar ' || l.space_name, coalesce('Falar com ' || l.contact_name || '.', 'Retorno combinado para agora.'),
           '/painel?tab=leads&id=' || l.id
      FROM luminix.platform_leads l
     WHERE l.next_contact_at BETWEEN now() - interval '1 day' AND now()
       AND l.status NOT IN ('registered', 'lost') AND NOT l.do_not_contact
    UNION ALL
    SELECT 'event:' || i.id || ':' || extract(epoch FROM i.starts_at)::bigint, 'event', i.title,
           'Hoje às ' || to_char(i.starts_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI') || '.',
           '/painel?tab=calendar'
      FROM luminix.platform_items i
     WHERE i.kind = 'event' AND i.status = 'open'
       AND i.starts_at BETWEEN now() - interval '1 hour' AND now() + interval '15 minutes'
  ) facts
  ON CONFLICT (key) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  DELETE FROM luminix.platform_notifications WHERE created_at < now() - interval '90 days';
  RETURN n;
END $$;

-- Worker: pega o que falta enviar, com os aparelhos de cada admin que não silenciou o tipo.
CREATE FUNCTION luminix.platform_claim_notifications()
RETURNS TABLE (id uuid, title text, body text, url text, subscription_id uuid, endpoint text,
  p256dh text, auth text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH batch AS (
    UPDATE luminix.platform_notifications n SET pushed_at = now()
     WHERE n.id IN (SELECT x.id FROM luminix.platform_notifications x WHERE x.pushed_at IS NULL
                     ORDER BY x.created_at LIMIT 50 FOR UPDATE SKIP LOCKED)
    RETURNING n.*
  )
  SELECT b.id, b.title, b.body, b.url, s.id, s.endpoint, s.p256dh, s.auth
    FROM batch b
    JOIN luminix.platform_admins a ON NOT (b.kind = ANY (a.muted))
    JOIN luminix.identities i ON i.id = a.identity_id AND i.status = 'active'
    JOIN luminix.platform_push_subscriptions s ON s.identity_id = a.identity_id;
END $$;

DO $$
DECLARE f text;
BEGIN
  REVOKE ALL ON FUNCTION luminix.platform_next_affiliate_code(text) FROM PUBLIC;
  FOREACH f IN ARRAY ARRAY[
    'platform_affiliate_pay(uuid, uuid, uuid[], text)', 'platform_leads_list(uuid)',
    'platform_lead_save(uuid, uuid, jsonb)', 'platform_lead_delete(uuid, uuid)',
    'platform_lead_events_list(uuid, uuid)', 'platform_lead_event_add(uuid, uuid, text, text)',
    'platform_items_list(uuid)', 'platform_item_save(uuid, uuid, jsonb)', 'platform_item_delete(uuid, uuid)',
    'platform_notifications_list(uuid)', 'platform_notifications_read(uuid, uuid)',
    'platform_notifications_mute(uuid, text[])', 'platform_push_save(uuid, text, text, text)',
    'platform_push_remove(uuid, text)', 'platform_push_devices(uuid)', 'platform_push_drop(uuid)',
    'platform_collect_notifications()', 'platform_claim_notifications()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION luminix.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION luminix.%s TO luminix_api', f);
  END LOOP;
END $$;

-- Lançamento: a lista de riscos que era fixa no painel vira um checklist que dá para concluir.
INSERT INTO luminix.platform_items (kind, title, status, data)
SELECT 'launch', t, 'todo', jsonb_build_object('area', a, 'severity', s, 'detail', d) FROM (VALUES
  ('Conferir o saldo da OpenAI', 'Operação', 'high', 'O limite do painel é do código do Luminix; quem para de verdade é o saldo pré-pago na OpenAI. Ligar recarga automática ou baixar o limite.'),
  ('Verificar o CNPJ na Meta para o WhatsApp', 'WhatsApp', 'high', 'Sem o CNPJ verificado, lembretes e vouchers não chegam no Brasil.'),
  ('Testar um pagamento real de ponta a ponta', 'Pagamentos', 'high', 'Cartão e Pix, cancelamento e reembolso, antes de cobrar o primeiro espaço.'),
  ('Testar uma restauração do banco', 'Operação', 'high', 'Restaurar o Neon (point-in-time) uma vez antes de ter clientes pagantes.'),
  ('Termos de uso e política de privacidade no site', 'Jurídico', 'high', 'O painel mostra dados de donos e contagens de clientes (LGPD).'),
  ('Monitor externo de uptime', 'Operação', 'medium', 'Se todas as máquinas do Fly caírem juntas, ninguém sobra para mandar o alerta. UptimeRobot ou Better Stack a cada 1 a 5 min.'),
  ('Definir o recibo dos pagamentos de indicação', 'Jurídico', 'medium', 'Pagar pessoa física por Pix exige registro e entra na contabilidade da Kommite.'),
  ('Link de indicação no cadastro do Luminix', 'Crescimento', 'low', 'Com ?ref=CÓDIGO no cadastro, a ligação com quem indicou fica automática.'),
  ('Conferir limites do Neon e do Fly', 'Operação', 'low', 'Conexões do pooler, armazenamento e tamanho das máquinas para 1000 espaços.')
) v(t, a, s, d);
