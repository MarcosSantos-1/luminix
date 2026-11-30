'use client'

import { useState } from 'react'
import { HomeView } from '../../../components/client-app/home-view'
import { useClinic } from '../../../components/client-app/use-clinic'
import { useClient } from '../../../lib/client-app/store'

export default function HomePage() {
  const { account, space, anamnesis } = useClient()
  const { clinic } = useClinic(space?.summary.slug ?? null)
  // New mix of services on every visit. The server renders nothing here (no account yet), so a
  // random seed cannot cause a hydration mismatch.
  const [seed] = useState(() => 1 + Math.floor(Math.random() * 1_000_000))
  if (!account || !space) return null
  return (
    <HomeView
      name={account.name}
      photo={anamnesis?.photo}
      summary={space.summary}
      appointments={space.appointments}
      unread={space.notices.filter((item) => !item.read).length}
      clinic={clinic}
      seed={seed}
    />
  )
}
