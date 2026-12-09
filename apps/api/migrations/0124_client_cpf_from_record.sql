-- O CPF respondido na ficha vai para o cadastro do cliente no espaço. Nunca sobrescreve o que a
-- equipe digitou, nem repete um CPF já usado por outro cadastro do mesmo espaço.
CREATE FUNCTION luminix.fill_client_tax_id() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_record jsonb; v_cpf text;
BEGIN
  IF NEW.tax_id IS NOT NULL OR NEW.client_profile_id IS NULL THEN RETURN NEW; END IF;
  IF NEW.anamnesis_shared THEN
    SELECT p.anamnesis INTO v_record FROM luminix.client_profiles p WHERE p.id = NEW.client_profile_id;
  ELSE
    v_record := NEW.client_anamnesis;
  END IF;
  v_cpf := regexp_replace(coalesce(luminix.anamnesis_field(v_record, 'cpf'), ''), '[^0-9]', '', 'g');
  IF luminix.valid_cpf(v_cpf) AND NOT EXISTS (
    SELECT FROM luminix.clinic_clients c
     WHERE c.clinic_id = NEW.clinic_id AND c.tax_id = v_cpf AND c.id <> NEW.id) THEN
    NEW.tax_id := v_cpf;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.fill_client_tax_id() FROM PUBLIC;

CREATE TRIGGER fill_client_tax_id
  BEFORE INSERT OR UPDATE OF client_anamnesis, anamnesis_shared, sex, birth_date
  ON luminix.clinic_clients
  FOR EACH ROW EXECUTE FUNCTION luminix.fill_client_tax_id();
