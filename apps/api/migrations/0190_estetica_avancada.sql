-- A categoria "Biomedicina" passa a se chamar "Estética avançada" (mesmo grupo, outro nome).
ALTER TABLE luminix.services NO FORCE ROW LEVEL SECURITY;
ALTER TABLE luminix.onboarding_drafts NO FORCE ROW LEVEL SECURITY;

UPDATE luminix.services SET category = 'Estética avançada' WHERE category = 'Biomedicina';
UPDATE luminix.onboarding_drafts
   SET payload = replace(payload::text, '"Biomedicina"', '"Estética avançada"')::jsonb
 WHERE status = 'draft' AND payload::text LIKE '%"Biomedicina"%';

ALTER TABLE luminix.services FORCE ROW LEVEL SECURITY;
ALTER TABLE luminix.onboarding_drafts FORCE ROW LEVEL SECURITY;
