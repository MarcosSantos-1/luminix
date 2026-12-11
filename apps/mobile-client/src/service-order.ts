// Mesmas regras da área do cliente na web (apps/web/lib/public-clinic.ts).
import type { Service } from './api'

/** Um bloco por categoria, na ordem em que o espaço organiza os serviços. */
export function groupServices(services: Service[]) {
  const groups = new Map<string, Service[]>()
  for (const service of services) {
    const category = service.category.trim() || 'Cuidados'
    groups.set(category, [...(groups.get(category) ?? []), service])
  }
  return [...groups].map(([name, items]) => ({ name, items }))
}

export { homeServices } from '@luminix/contracts/home-services'
