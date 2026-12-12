// Same keys as the public categories of the site and the client area (clinic-categories.ts on web).
export const clinicCategoryOptions = [
  // One "Estética" for the owner; the key stays the legacy facial one (the three keys are the same
  // thing to the client area, which shows them all as "Estética").
  { id: 'estetica-facial', label: 'Estética' },
  { id: 'cabelo', label: 'Cabeleireiro feminino' },
  { id: 'barbearia', label: 'Barbearia' },
  { id: 'unhas', label: 'Nail design' },
  { id: 'sobrancelhas', label: 'Sobrancelhas' },
  { id: 'cilios', label: 'Cílios' },
  { id: 'depilacao', label: 'Depilação' },
  { id: 'massoterapia', label: 'Massoterapia' },
  { id: 'quiropraxia', label: 'Quiropraxia' },
  { id: 'tatuagem', label: 'Tatuagem' },
  { id: 'piercing', label: 'Piercing' },
] as const
export type ClinicCategory = (typeof clinicCategoryOptions)[number]['id']
