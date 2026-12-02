'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  clearTourHandoff,
  editorTourSteps,
  ManagerTour,
  peekTourHandoff,
} from '@/components/manager/manager-tour'

/**
 * The panel tour's part inside the site editor. It only shows when the panel tour sent the
 * person here; at the end it goes back to the panel, which resumes on the next step.
 */
export function SiteEditorTour({ backHref }: { backHref: string }) {
  const router = useRouter()
  const [touring, setTouring] = useState(false)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads sessionStorage once
    if (peekTourHandoff()) setTouring(true)
  }, [])
  if (!touring) return null
  return (
    <ManagerTour
      canManageSettings
      steps={editorTourSteps}
      finishLabel="Voltar ao painel"
      onStep={() => undefined}
      onClose={() => {
        clearTourHandoff()
        setTouring(false)
      }}
      onFinish={() => router.push(backHref)}
    />
  )
}
