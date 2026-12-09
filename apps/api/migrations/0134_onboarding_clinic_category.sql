-- A categoria escolhida no cadastro ("Espaço") vira a categoria pública do espaço
-- (public_showcase.heroCategory), a mesma que a área da cliente mostra em "Seus espaços" e que o
-- editor do site já permite trocar. Sem escolha, nada muda: vale a categoria dos serviços.
CREATE FUNCTION luminix.persist_onboarding_category()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_category text := NEW.payload->'clinic'->>'category';
BEGIN
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed'
    AND v_category IN ('cabelo', 'tatuagem', 'barbearia', 'unhas', 'depilacao', 'massoterapia',
      'quiropraxia', 'estetica-avancada', 'estetica-facial', 'estetica-corporal',
      'sobrancelhas', 'cilios', 'piercing') THEN
    UPDATE luminix.clinic_profiles
      SET public_showcase = public_showcase || jsonb_build_object('heroCategory', v_category),
        updated_at = now()
      WHERE clinic_id = NEW.clinic_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION luminix.persist_onboarding_category() FROM PUBLIC;
CREATE TRIGGER persist_onboarding_category AFTER UPDATE ON luminix.onboarding_drafts
  FOR EACH ROW EXECUTE FUNCTION luminix.persist_onboarding_category();
