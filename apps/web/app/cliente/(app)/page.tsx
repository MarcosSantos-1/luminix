'use client'

import { useCallback, useEffect, useState } from 'react'
import { HomeGifts } from '../../../components/client-app/home-gifts'
import { HomeView } from '../../../components/client-app/home-view'
import { useClinic } from '../../../components/client-app/use-clinic'
import { loadGifts, loadOwnPackages, useClient } from '../../../lib/client-app/store'
import type { Gift, OwnPackage } from '../../../lib/client-app/types'

export default function HomePage() {
  const { account, space, anamnesis } = useClient()
  const { clinic } = useClinic(space?.summary.slug ?? null)
  // New mix of services on every visit. The server renders nothing here (no account yet), so a
  // random seed cannot cause a hydration mismatch.
  const [seed] = useState(() => 1 + Math.floor(Math.random() * 1_000_000))
  // Gifts she got and has not used up (ADR-049): the home shows them first.
  const slug = space?.summary.slug ?? null
  const appointments = space?.appointments
  const [gifts, setGifts] = useState<{ slug: string; list: OwnPackage[] } | null>(null)
  useEffect(() => {
    if (!slug) return
    let active = true
    void loadOwnPackages(slug).then((list) => {
      if (active) setGifts({ slug, list: (list ?? []).filter((item) => item.giftFrom) })
    })
    return () => {
      active = false
    }
  }, [slug, appointments])
  // Gifts she bought: the ones waiting for her Pix or to be sent.
  const [bought, setBought] = useState<{ slug: string; list: Gift[] } | null>(null)
  const refreshBought = useCallback(async () => {
    if (!slug) return
    const list = await loadGifts(slug)
    if (list) setBought({ slug, list })
  }, [slug])
  useEffect(() => {
    if (!slug) return
    let active = true
    void loadGifts(slug).then((list) => {
      if (active && list) setBought({ slug, list })
    })
    return () => {
      active = false
    }
  }, [slug])
  if (!account || !space) return null
  return (
    <HomeView
      name={account.name}
      photo={anamnesis?.photo}
      summary={space.summary}
      appointments={space.appointments}
      unread={space.notices.filter((item) => !item.read).length}
      clinic={
        clinic && {
          ...clinic,
          services: clinic.services.filter((item) => !space.blockedServiceIds.includes(item.id)),
        }
      }
      seed={seed}
      gifts={gifts && gifts.slug === slug ? gifts.list : []}
      vouchers={space.vouchers}
      boughtGifts={
        bought && bought.slug === slug ? (
          <HomeGifts
            slug={bought.slug}
            spaceName={space.summary.name}
            gifts={bought.list}
            onChange={refreshBought}
          />
        ) : null
      }
    />
  )
}
