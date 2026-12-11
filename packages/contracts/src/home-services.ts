// Order of the services on the client area home: web, app and the admin editor use the same draw.

type HomeService = { id: string; name: string; category: string; isEvaluation?: boolean }

const evaluation = (service: HomeService) =>
  Boolean(service.isEvaluation) || /avalia|consulta/i.test(service.name)

const categoryOf = (service: HomeService) => service.category.trim() || 'Cuidados'

function seeded(seed: number) {
  let value = seed >>> 0 || 1
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0
    return value / 4294967296
  }
}

/**
 * First the services the space pinned, in its order; the rest is drawn (by seed) taking one per
 * category in turn. An evaluation that was only drawn opens the list.
 */
export function homeServices<T extends HomeService>(
  services: T[],
  pinnedIds: string[],
  count: number,
  seed: number,
): T[] {
  const byId = new Map(services.map((service) => [service.id, service]))
  const pinned = pinnedIds
    .map((id) => byId.get(id))
    .filter((service): service is T => Boolean(service))
  const used = new Set(pinned.map((service) => service.id))
  const random = seeded(seed)
  const shuffle = <Item>(items: Item[]) => {
    const list = [...items]
    for (let index = list.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1))
      ;[list[index], list[other]] = [list[other]!, list[index]!]
    }
    return list
  }
  const byCategory = new Map<string, T[]>()
  for (const service of services) {
    if (used.has(service.id)) continue
    const items = byCategory.get(categoryOf(service))
    if (items) items.push(service)
    else byCategory.set(categoryOf(service), [service])
  }
  const groups = shuffle([...byCategory.values()].map((items) => shuffle(items)))
  // Categories already pinned go to the end of the round, so new ones show first.
  const pinnedCategories = new Set(pinned.map(categoryOf))
  groups.sort(
    (left, right) =>
      Number(pinnedCategories.has(categoryOf(left[0]!))) -
      Number(pinnedCategories.has(categoryOf(right[0]!))),
  )
  const result = [...pinned]
  for (
    let round = 0;
    result.length < count && groups.some((group) => group.length > round);
    round += 1
  )
    for (const group of groups) {
      const service = group[round]
      if (service && result.length < count) result.push(service)
    }
  const list = result.slice(0, count)
  const first = list.findIndex((service) => !used.has(service.id) && evaluation(service))
  if (first > 0) list.unshift(...list.splice(first, 1))
  return list
}
