-- A assinatura do Luminix é uma conta fixa obrigatória de todo espaço: aparece no Financeiro, pode
-- receber baixa como as outras, mas não pode ser editada nem arquivada. Valor e vencimento são
-- calculados na leitura a partir da assinatura (ADR-039).

ALTER TABLE luminix.finance_bills
  ADD COLUMN system_key text CHECK (system_key IS NULL OR system_key = 'luminix');
CREATE UNIQUE INDEX finance_bills_system ON luminix.finance_bills(clinic_id, system_key)
  WHERE system_key IS NOT NULL;

INSERT INTO luminix.finance_bills (clinic_id, name, category, amount_cents, system_key)
SELECT id, 'Assinatura Luminix', 'Serviços', 9990, 'luminix' FROM luminix.clinics;

CREATE FUNCTION luminix.ensure_luminix_bill() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO luminix.finance_bills (clinic_id, name, category, amount_cents, system_key)
    VALUES (NEW.id, 'Assinatura Luminix', 'Serviços', 9990, 'luminix')
    ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION luminix.ensure_luminix_bill() FROM PUBLIC;
CREATE TRIGGER ensure_luminix_bill AFTER INSERT ON luminix.clinics
  FOR EACH ROW EXECUTE FUNCTION luminix.ensure_luminix_bill();

CREATE FUNCTION luminix.protect_system_bill() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'System bill cannot be changed' USING ERRCODE = '22023';
END $$;
CREATE TRIGGER protect_system_bill BEFORE UPDATE ON luminix.finance_bills
  FOR EACH ROW WHEN (OLD.system_key IS NOT NULL)
  EXECUTE FUNCTION luminix.protect_system_bill();
