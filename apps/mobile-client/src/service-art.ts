import art11 from '../assets/services/unhas.png'
import art10 from '../assets/services/tatuagem.png'
import art9 from '../assets/services/sobrancelhas.png'
import art8 from '../assets/services/quiropraxia.png'
import art7 from '../assets/services/piercing.png'
import art6 from '../assets/services/massoterapia.png'
import art5 from '../assets/services/estetica-facial.png'
import art4 from '../assets/services/estetica-corporal.png'
import art3 from '../assets/services/estetica-avancada.png'
import art2 from '../assets/services/depilacao.png'
import art1 from '../assets/services/cilios.png'
import art0 from '../assets/services/cabelo.png'
import type { ImageSourcePropType } from 'react-native'
import type { Service } from './api'

// Uses the same category artwork as the responsive client area.
export function serviceArt(service: Service): ImageSourcePropType | null {
  const category = service.category
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
  if (/tatuag|tattoo/.test(category)) return art10
  if (/piercing/.test(category)) return art7
  if (/sobrancelha/.test(category)) return art9
  if (/cilio/.test(category)) return art1
  if (/barbear|barbeiro|cabel|capilar/.test(category)) return art0
  if (/unha|nail|manicure|pedicure/.test(category)) return art11
  if (/depil/.test(category)) return art2
  if (/quiropr/.test(category)) return art8
  if (/massag|massoterap/.test(category)) return art6
  if (/avancad|biomedic|harmoniza/.test(category)) return art3
  if (/facial/.test(category)) return art5
  if (/corporal/.test(category)) return art4
  return null
}
