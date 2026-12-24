import { servicePhotoKey } from '@luminix/contracts/service-photo'
import type { Service } from './api'
import cabelo2 from '../assets/services/cabelo-2.jpg'
import cabelo from '../assets/services/cabelo.jpg'
import cilios2 from '../assets/services/cilios-2.jpg'
import cilios from '../assets/services/cilios.jpg'
import depilacao2 from '../assets/services/depilacao-2.jpg'
import depilacao3 from '../assets/services/depilacao-3.jpg'
import depilacao from '../assets/services/depilacao.jpg'
import esteticaAvancada2 from '../assets/services/estetica-avancada-2.jpg'
import esteticaAvancada3 from '../assets/services/estetica-avancada-3.jpg'
import esteticaAvancada4 from '../assets/services/estetica-avancada-4.jpg'
import esteticaAvancada from '../assets/services/estetica-avancada.jpg'
import esteticaCorporal2 from '../assets/services/estetica-corporal-2.jpg'
import esteticaCorporal3 from '../assets/services/estetica-corporal-3.jpg'
import esteticaCorporal4 from '../assets/services/estetica-corporal-4.jpg'
import esteticaCorporal from '../assets/services/estetica-corporal.jpg'
import esteticaFacial2 from '../assets/services/estetica-facial-2.jpg'
import esteticaFacial3 from '../assets/services/estetica-facial-3.jpg'
import esteticaFacial4 from '../assets/services/estetica-facial-4.jpg'
import esteticaFacial from '../assets/services/estetica-facial.jpg'
import massoterapia2 from '../assets/services/massoterapia-2.jpg'
import massoterapia from '../assets/services/massoterapia.jpg'
import piercing2 from '../assets/services/piercing-2.jpg'
import piercing from '../assets/services/piercing.jpg'
import quiropraxia2 from '../assets/services/quiropraxia-2.jpg'
import quiropraxia from '../assets/services/quiropraxia.jpg'
import sobrancelhas2 from '../assets/services/sobrancelhas-2.jpg'
import sobrancelhas from '../assets/services/sobrancelhas.jpg'
import tatuagem2 from '../assets/services/tatuagem-2.jpg'
import tatuagem3 from '../assets/services/tatuagem-3.jpg'
import tatuagem from '../assets/services/tatuagem.jpg'
import unhas2 from '../assets/services/unhas-2.jpg'
import unhas from '../assets/services/unhas.jpg'

const photos: Record<string, number> = {
  'cabelo-2': cabelo2,
  cabelo: cabelo,
  'cilios-2': cilios2,
  cilios: cilios,
  'depilacao-2': depilacao2,
  'depilacao-3': depilacao3,
  depilacao: depilacao,
  'estetica-avancada-2': esteticaAvancada2,
  'estetica-avancada-3': esteticaAvancada3,
  'estetica-avancada-4': esteticaAvancada4,
  'estetica-avancada': esteticaAvancada,
  'estetica-corporal-2': esteticaCorporal2,
  'estetica-corporal-3': esteticaCorporal3,
  'estetica-corporal-4': esteticaCorporal4,
  'estetica-corporal': esteticaCorporal,
  'estetica-facial-2': esteticaFacial2,
  'estetica-facial-3': esteticaFacial3,
  'estetica-facial-4': esteticaFacial4,
  'estetica-facial': esteticaFacial,
  'massoterapia-2': massoterapia2,
  massoterapia: massoterapia,
  'piercing-2': piercing2,
  piercing: piercing,
  'quiropraxia-2': quiropraxia2,
  quiropraxia: quiropraxia,
  'sobrancelhas-2': sobrancelhas2,
  sobrancelhas: sobrancelhas,
  'tatuagem-2': tatuagem2,
  'tatuagem-3': tatuagem3,
  tatuagem: tatuagem,
  'unhas-2': unhas2,
  unhas: unhas,
}
export function serviceArt(service: Service) {
  if (service.photoUrl) return { uri: service.photoUrl }
  const key = servicePhotoKey(service, service.spaceCategory)
  return key ? photos[key] : null
}
