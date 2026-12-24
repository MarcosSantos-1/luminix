type Service = { name: string; category: string; audience?: 'men' | 'women' }

function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

export function categoryForService({ category, name }: Service) {
  const label = normalize(category)
  if (/tatuag|tattoo/.test(label)) return 'tatuagem'
  if (/piercing/.test(label)) return 'piercing'
  if (/sobrancelha/.test(label)) return 'sobrancelhas'
  if (/cilio/.test(label)) return 'cilios'
  if (/barbear|barbeiro/.test(label)) return 'barbearia'
  if (/cabel|capilar/.test(label))
    return /\b(masculin\w*|barba|barbear\w*|fade|navalh\w*)\b/.test(normalize(name))
      ? 'barbearia'
      : 'cabelo'
  if (/unha|nail|manicure|pedicure/.test(label)) return 'unhas'
  if (/depil/.test(label)) return 'depilacao'
  if (/quiropr/.test(label)) return 'quiropraxia'
  if (/massag|massoterap/.test(label)) return 'massoterapia'
  if (/avancad|biomedic|harmoniza/.test(label)) return 'estetica-avancada'
  if (/facial/.test(label)) return 'estetica-facial'
  if (/corporal/.test(label)) return 'estetica-corporal'
  return null
}

// Match the procedure within its category so "laser" and "botox" stay unambiguous.
export function servicePhotoKey(service: Service, spaceCategory?: string | null) {
  const name = normalize(service.name)
  const category = categoryForService(service)
  switch (category) {
    case 'barbearia':
      return 'cabelo-2'
    case 'cabelo':
      return service.audience === 'men' ||
        /masculin/.test(normalize(service.category)) ||
        (spaceCategory === 'barbearia' && service.audience !== 'women' && !/feminin/.test(name))
        ? 'cabelo-2'
        : category
    case 'depilacao':
      if (/laser/.test(name)) return 'depilacao-3'
      if (/linha|egipcia/.test(name)) return 'depilacao-2'
      break
    case 'tatuagem':
      if (/remocao|remover/.test(name)) return 'tatuagem-3'
      if (/media|grande|blackwork|mandala/.test(name)) return 'tatuagem-2'
      break
    case 'estetica-facial':
      if (/fototerapia|\bled\b/.test(name)) return 'estetica-facial-3'
      if (/microagulh/.test(name)) return 'estetica-facial-4'
      if (/peeling de diamante/.test(name)) return 'estetica-facial-2'
      break
    case 'estetica-avancada':
      if (/labial|labios/.test(name)) return 'estetica-avancada-2'
      if (/laser|co[2₂]/.test(name)) return 'estetica-avancada-3'
      if (/capilar/.test(name)) return 'estetica-avancada-4'
      break
    case 'estetica-corporal':
      if (/esfolia/.test(name)) return 'estetica-corporal-2'
      if (/drenagem|massagem/.test(name)) return 'estetica-corporal-3'
      if (/criolipolise/.test(name)) return 'estetica-corporal-4'
      break
    case 'massoterapia':
      if (/pedras/.test(name)) return 'massoterapia-2'
      if (/drenagem/.test(name)) return 'estetica-corporal-3'
      break
    case 'unhas':
      if (/pedicure|\bpes?\b/.test(name)) return 'unhas-2'
      break
    case 'sobrancelhas':
      if (/lamina/.test(name)) return 'sobrancelhas-2'
      break
    case 'cilios':
      if (/lifting/.test(name)) return 'cilios-2'
      break
    case 'piercing':
      if (/nostril|nariz/.test(name)) return 'piercing-2'
      break
    case 'quiropraxia':
      if (/torac|coluna|costas/.test(name)) return 'quiropraxia-2'
      break
    case null:
      if (/depila.*laser/.test(name)) return 'depilacao-3'
      if (/limpeza de pele|peeling/.test(name)) return 'estetica-facial'
      if (/corte masculino/.test(name)) return 'cabelo-2'
  }
  return category
}
