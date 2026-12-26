export type AnnouncementLink = { href: string; external: boolean }

/**
 * Where an announcement's button goes: a page of this app (`/c/…`) or an https site, in a new tab.
 * Anything else (including `//host`, which looks internal but leaves the app) has no button.
 */
export function announcementLink(url: string | null | undefined): AnnouncementLink | null {
  if (!url || !/^(https:\/\/|\/)/i.test(url)) return null
  const base = 'https://app.invalid'
  let target: URL
  try {
    target = new URL(url, base)
  } catch {
    return null
  }
  if (url.startsWith('/'))
    return target.origin === base
      ? { href: target.pathname + target.search + target.hash, external: false }
      : null
  return { href: target.href, external: true }
}
