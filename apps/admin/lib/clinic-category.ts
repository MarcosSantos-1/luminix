// Same keys as the public categories of the site and the client area (clinic-categories.ts on web).
export const clinicCategoryOptions = [
  { id: 'estetica-facial', label: 'Estética facial' },
  { id: 'estetica-corporal', label: 'Estética corporal' },
  { id: 'estetica-avancada', label: 'Estética avançada' },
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
