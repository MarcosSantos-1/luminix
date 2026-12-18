-- Painel da Kommite: "Remover espaço". Não apaga nada: o espaço vai para 'archived', que já tira
-- ele do painel, do login (list_staff_clinics / authorize_staff_clinic só aceitam draft e active)
-- e do site público. Os dados ficam no banco e dá para desfazer voltando o status.
CREATE FUNCTION luminix.platform_remove_clinic(p_identity uuid, p_clinic uuid)
RETURNS TABLE (slug text, name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_slug text; v_name text; v_card text;
BEGIN
  PERFORM luminix.platform_require_admin(p_identity);
  SELECT c.slug, c.name INTO v_slug, v_name FROM luminix.clinics c
   WHERE c.id = p_clinic AND c.status <> 'archived' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Clinic not found' USING ERRCODE = 'P0002'; END IF;
  -- Cartão ativo na Stripe continuaria cobrando um espaço que ninguém mais abre.
  SELECT s.stripe_subscription_id INTO v_card FROM luminix.clinic_subscriptions s
   WHERE s.clinic_id = p_clinic;
  IF v_card IS NOT NULL THEN
    RAISE EXCEPTION 'Este espaço tem assinatura com cartão na Stripe. Cancele a assinatura antes de remover.'
      USING ERRCODE = '55000';
  END IF;
  UPDATE luminix.clinics SET status = 'archived' WHERE id = p_clinic;
  RETURN QUERY SELECT v_slug, v_name;
END $$;
REVOKE ALL ON FUNCTION luminix.platform_remove_clinic(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.platform_remove_clinic(uuid, uuid) TO luminix_api;
