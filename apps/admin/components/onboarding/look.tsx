'use client'

import { useEffect } from 'react'

/*
 * The material of the onboarding cards, chosen by the owner on screen: the same crystal on both
 * sizes, a little more solid on wide screens. Painted on <html> so cards in drawers and dialogs
 * follow it too.
 */
const phone = { opacity: 28, blur: 18, saturation: 115, edge: 50, tint: '#333333' }
const wide = { ...phone, opacity: 49 }

export function OnboardingLook() {
  useEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia('(max-width: 719px)')
    const paint = () => {
      const look = media.matches ? phone : wide
      root.dataset.obCards = 'glass'
      root.style.setProperty('--ob-opacity', `${look.opacity}%`)
      root.style.setProperty('--ob-filter', `blur(${look.blur}px) saturate(${look.saturation}%)`)
      root.style.setProperty('--ob-edge', `${look.edge}%`)
      root.style.setProperty('--ob-tint', look.tint)
    }
    paint()
    media.addEventListener('change', paint)
    return () => {
      media.removeEventListener('change', paint)
      delete root.dataset.obCards
      for (const name of ['--ob-opacity', '--ob-filter', '--ob-edge', '--ob-tint'])
        root.style.removeProperty(name)
    }
  }, [])
  return null
}
