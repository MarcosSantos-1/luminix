'use client'

import { useEffect } from 'react'

/**
 * Safari on iPhone paints the band behind the status bar (and the rubber band) with the page's
 * background, not with what is drawn at the top. The root takes the color of whatever sits at the
 * top of the screen (login hero, space hero, loading cover, light pages), so the band blends in.
 */
function solidColor(value: string): string | null {
  const match = /rgba?\(([^)]+)\)/.exec(value)
  if (!match) return null
  const [r, g, b, a = '1'] = match[1].split(/[ ,/]+/).filter(Boolean)
  return Number(a) < 0.5 ? null : `rgb(${r}, ${g}, ${b})`
}

function topColor(): string | null {
  let element = document.elementFromPoint(window.innerWidth / 2, 1)
  while (element && element !== document.body) {
    const style = getComputedStyle(element)
    const color =
      (style.backgroundImage.includes('gradient') && solidColor(style.backgroundImage)) ||
      solidColor(style.backgroundColor)
    if (color) return color
    element = element.parentElement
  }
  return null
}

/** Mounted once per page family (client area, clinic site). */
export function SafeAreaTint() {
  useEffect(() => {
    let frame = 0
    let last = ''
    const paint = () => {
      frame = 0
      const color = topColor()
      if ((color ?? '') === last) return
      last = color ?? ''
      // Nothing solid at the top (a photo): the page's own CSS background stays.
      document.documentElement.style.backgroundColor = color ?? ''
      document.body.style.backgroundColor = color ?? ''
      if (!color) return
      let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      if (!meta) {
        meta = document.createElement('meta')
        meta.name = 'theme-color'
        document.head.appendChild(meta)
      }
      meta.content = color
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(paint)
    }
    schedule()
    // Screens, covers and the space's colors change without a navigation.
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    })
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      if (frame) window.cancelAnimationFrame(frame)
      document.documentElement.style.backgroundColor = ''
      document.body.style.backgroundColor = ''
    }
  }, [])
  return null
}
