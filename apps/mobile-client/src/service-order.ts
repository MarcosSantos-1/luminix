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

function seeded(seed: number) {
  let value = seed >>> 0 || 1
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0
    return value / 4294967296
  }
}

/**
 * Serviços do Início: primeiro os que a clínica fixou, na posição escolhida por ela; o resto é
 * sorteado revezando as categorias, para mostrar a variedade do espaço.
 */
export function homeServices(
  services: Service[],
  pinnedIds: string[],
  count: number,
  seed: number,
) {
  const byId = new Map(services.map((service) => [service.id, service]))
  const pinned = pinnedIds
    .map((id) => byId.get(id))
    .filter((service): service is Service => Boolean(service))
  const used = new Set(pinned.map((service) => service.id))
  const random = seeded(seed)
  const shuffle = <T>(items: T[]) => {
    const list = [...items]
    for (let index = list.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1))
      ;[list[index], list[other]] = [list[other]!, list[index]!]
    }
    return list
  }
  const groups = shuffle(
    groupServices(services.filter((service) => !used.has(service.id))).map((group) =>
      shuffle(group.items),
    ),
  )
  // Categorias já fixadas vão para o fim da rodada, para as outras aparecerem antes.
  const pinnedCategories = new Set(pinned.map((service) => service.category.trim() || 'Cuidados'))
  groups.sort(
    (left, right) =>
      Number(pinnedCategories.has(left[0]!.category.trim() || 'Cuidados')) -
      Number(pinnedCategories.has(right[0]!.category.trim() || 'Cuidados')),
  )
  const result = [...pinned]
  for (let round = 0; result.length < count && groups.some((g) => g.length > round); round += 1)
    for (const group of groups) {
      const service = group[round]
      if (service && result.length < count) result.push(service)
    }
  return result.slice(0, count)
}
