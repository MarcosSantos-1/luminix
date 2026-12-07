-- Convite da ficha para o app (ADR-027, ADR-050): a equipe cadastra a cliente e manda um link pelo
-- próprio WhatsApp. Quem abre e entra (ou cria a conta) passa a usar ESSA ficha: o vínculo
-- preenche `client_profile_id` da ficha local, sem criar outra. Um convite por ficha; reenviar
-- devolve o mesmo link. luminix_api não lê o link (só quando foi aberto e aceito).

CREATE TABLE luminix.client_invites (
  clinic_id uuid NOT NULL REFERENCES luminix.clinics(id),
  clinic_client_id uuid NOT NULL,
  token text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{43}$'),
  created_by_membership_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  accepted_at timestamptz,
  PRIMARY KEY (clinic_id, clinic_client_id),
  FOREIGN KEY (clinic_id, clinic_client_id) REFERENCES luminix.clinic_clients(clinic_id, id),
  FOREIGN KEY (clinic_id, created_by_membership_id)
    REFERENCES luminix.clinic_memberships(clinic_id, id)
);
ALTER TABLE luminix.client_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE luminix.client_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY clinic_scope ON luminix.client_invites
  USING (clinic_id = luminix.current_clinic_id())
  WITH CHECK (clinic_id = luminix.current_clinic_id());
CREATE TRIGGER prevent_tenant_move BEFORE UPDATE ON luminix.client_invites
  FOR EACH ROW EXECUTE FUNCTION luminix.prevent_tenant_move();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON luminix.client_invites
  FOR EACH ROW EXECUTE FUNCTION luminix.audit_change();
REVOKE ALL ON luminix.client_invites FROM PUBLIC;
GRANT SELECT (clinic_id, clinic_client_id, created_at, opened_at, accepted_at)
  ON luminix.client_invites TO luminix_api;

-- The team asks for the link (client:manage). Only for a record not yet linked to an account.
CREATE FUNCTION luminix.staff_invite_client(p_clinic uuid, p_client uuid, p_token text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_member uuid; v_token text;
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id()
    OR p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'Invalid invite' USING ERRCODE = '22023';
  END IF;
  SELECT membership_id INTO v_member FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'client:manage');
  PERFORM 1 FROM luminix.clinic_clients
   WHERE clinic_id = p_clinic AND id = p_client AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client not found' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM luminix.clinic_clients
              WHERE clinic_id = p_clinic AND id = p_client
                AND client_profile_id IS NOT NULL AND client_removed_at IS NULL) THEN
    RAISE EXCEPTION 'Already linked' USING ERRCODE = '55000';
  END IF;
  INSERT INTO luminix.client_invites (clinic_id, clinic_client_id, token, created_by_membership_id)
    VALUES (p_clinic, p_client, p_token, v_member)
  ON CONFLICT (clinic_id, clinic_client_id) DO UPDATE
    SET accepted_at = NULL
  RETURNING token INTO v_token;
  RETURN v_token;
END $$;

-- Public view of an invite (no login). p_open marks the first time a person opened it.
CREATE FUNCTION luminix.read_client_invite(p_token text, p_open boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_invite luminix.client_invites%ROWTYPE;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN RETURN NULL; END IF;
  SELECT * INTO v_invite FROM luminix.client_invites WHERE token = p_token;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_open AND v_invite.opened_at IS NULL THEN
    UPDATE luminix.client_invites SET opened_at = now()
     WHERE clinic_id = v_invite.clinic_id AND clinic_client_id = v_invite.clinic_client_id;
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'state', CASE WHEN v_invite.accepted_at IS NOT NULL OR cc.client_profile_id IS NOT NULL
                    THEN 'accepted' ELSE 'open' END,
      'firstName', split_part(btrim(cc.display_name), ' ', 1),
      'clinic', jsonb_build_object(
        'name', c.name,
        'slug', CASE WHEN cp.public_enabled THEN c.slug END,
        'theme', st.theme,
        'logoKey', logo.large_object_key))
      FROM luminix.clinic_clients cc
      JOIN luminix.clinics c ON c.id = cc.clinic_id
      LEFT JOIN luminix.clinic_profiles cp ON cp.clinic_id = c.id
      LEFT JOIN luminix.media_assets logo ON logo.clinic_id = c.id
        AND logo.id = cp.logo_asset_id AND logo.status = 'ready'
      LEFT JOIN luminix.clinic_settings st ON st.clinic_id = c.id
     WHERE cc.clinic_id = v_invite.clinic_id AND cc.id = v_invite.clinic_client_id
       AND cc.status = 'active' AND c.status = 'active');
END $$;

-- The signed-in person takes the record the space created for her. If she already is a client
-- of this space with another record, the team merges them (refused here, nothing changes).
CREATE FUNCTION luminix.client_accept_invite(p_token text, p_share boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_invite luminix.client_invites%ROWTYPE; v_profile luminix.client_profiles%ROWTYPE;
  v_slug text;
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'Invite unavailable' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO v_profile FROM luminix.client_profiles WHERE identity_id = luminix.client_identity();
  IF NOT FOUND OR v_profile.display_name IS NULL THEN
    RAISE EXCEPTION 'Profile missing' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_invite FROM luminix.client_invites WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invite unavailable' USING ERRCODE = '55000'; END IF;
  SELECT c.slug INTO v_slug FROM luminix.clinics c WHERE c.id = v_invite.clinic_id AND c.status = 'active';
  -- Already hers (opened twice): nothing to do.
  IF EXISTS (SELECT 1 FROM luminix.clinic_clients
              WHERE clinic_id = v_invite.clinic_id AND id = v_invite.clinic_client_id
                AND client_profile_id = v_profile.id) THEN
    UPDATE luminix.clinic_clients SET client_removed_at = NULL
     WHERE clinic_id = v_invite.clinic_id AND id = v_invite.clinic_client_id;
    RETURN v_slug;
  END IF;
  IF v_slug IS NULL OR v_invite.accepted_at IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM luminix.clinic_clients
     WHERE clinic_id = v_invite.clinic_id AND id = v_invite.clinic_client_id
       AND status = 'active' AND client_profile_id IS NULL) THEN
    RAISE EXCEPTION 'Invite unavailable' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM luminix.clinic_clients
              WHERE clinic_id = v_invite.clinic_id AND client_profile_id = v_profile.id) THEN
    RAISE EXCEPTION 'Already client' USING ERRCODE = '55000';
  END IF;
  UPDATE luminix.clinic_clients
     SET client_profile_id = v_profile.id,
         client_removed_at = NULL,
         anamnesis_shared = coalesce(p_share, false),
         contact_email = coalesce(contact_email, v_profile.contact_email),
         contact_phone = coalesce(contact_phone, v_profile.contact_phone),
         sex = coalesce(sex, CASE WHEN p_share
           THEN luminix.anamnesis_field(v_profile.anamnesis, 'sex') END),
         birth_date = coalesce(birth_date, CASE WHEN p_share
           THEN luminix.anamnesis_field(v_profile.anamnesis, 'birthDate')::date END),
         updated_at = now()
   WHERE clinic_id = v_invite.clinic_id AND id = v_invite.clinic_client_id;
  UPDATE luminix.client_invites SET accepted_at = now(), opened_at = coalesce(opened_at, now())
   WHERE clinic_id = v_invite.clinic_id AND clinic_client_id = v_invite.clinic_client_id;
  RETURN v_slug;
END $$;

REVOKE ALL ON FUNCTION luminix.staff_invite_client(uuid, uuid, text),
  luminix.read_client_invite(text, boolean), luminix.client_accept_invite(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.staff_invite_client(uuid, uuid, text),
  luminix.read_client_invite(text, boolean), luminix.client_accept_invite(text, boolean) TO luminix_api;
