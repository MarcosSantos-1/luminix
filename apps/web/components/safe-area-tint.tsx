'use client'

import { useEffect } from 'react'

/**
 * Safari on iPhone paints the band behind the status bar (and the rubber band) with the page's
 * background, not with what is drawn at the top. The root takes the color of whatever sits at the
 * top of the screen (login hero, space hero, loading cover, light pages), so the band blends in.
 */
const colorPattern = /rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/g

/** The first opaque color in a CSS value (`rgb()` or `color(srgb …)`, as computed). */
function solidColor(value: string): string | null {
  for (const match of value.matchAll(colorPattern)) {
    const parts = (match[1] ?? match[2])
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number)
    const [r, g, b, a = 1] = match[1]
      ? parts
      : [parts[0] * 255, parts[1] * 255, parts[2] * 255, parts[3]]
    if (a >= 0.5) return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`
  }
  return null
}

/** Glows and lines are layered over a base gradient (the last layer): its first color wins. */
function gradientColor(image: string): string | null {
  const layers = image.split(/(?:linear|radial|conic)-gradient\(/).slice(1)
  for (const layer of layers.reverse()) {
    const color = solidColor(layer)
    if (color) return color
  }
  return null
}

function topColor(): string | null {
  let element = document.elementFromPoint(window.innerWidth / 2, 1)
  while (element && element !== document.body) {
    const style = getComputedStyle(element)
    const color = gradientColor(style.backgroundImage) || solidColor(style.backgroundColor)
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
