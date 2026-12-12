-- A assinatura do Luminix deixa de ser obrigatória no Financeiro: quem não paga o Luminix tira a
-- conta da lista e pode trazer de volta. Nome, valor e vencimento continuam protegidos.
DROP TRIGGER protect_system_bill ON luminix.finance_bills;
CREATE TRIGGER protect_system_bill BEFORE UPDATE ON luminix.finance_bills
  FOR EACH ROW WHEN (OLD.system_key IS NOT NULL AND (NEW.name IS DISTINCT FROM OLD.name
    OR NEW.category IS DISTINCT FROM OLD.category
    OR NEW.amount_cents IS DISTINCT FROM OLD.amount_cents
    OR NEW.due_day IS DISTINCT FROM OLD.due_day
    OR NEW.system_key IS DISTINCT FROM OLD.system_key))
  EXECUTE FUNCTION luminix.protect_system_bill();

CREATE FUNCTION luminix.set_luminix_bill(p_clinic uuid, p_shown boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF p_clinic IS DISTINCT FROM luminix.current_clinic_id() OR p_shown IS NULL THEN
    RAISE EXCEPTION 'Invalid finance bill' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM luminix.authorize_staff_clinic(
    nullif(current_setting('luminix.identity_id', true), '')::uuid, p_clinic, 'finance:manage');
  UPDATE luminix.finance_bills
     SET status = CASE WHEN p_shown THEN 'active' ELSE 'archived' END, updated_at = now()
   WHERE clinic_id = p_clinic AND system_key = 'luminix';
END $$;
REVOKE ALL ON FUNCTION luminix.set_luminix_bill(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION luminix.set_luminix_bill(uuid, boolean) TO luminix_api;
