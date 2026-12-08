'use client'

import { useEffect, useState } from 'react'

/** Time to notice the warning after it is on screen, before the button accepts a tap. */
const READ_MS = 900
/** Never leaves the button locked if the browser does not report the card as visible. */
const LIMIT_MS = 3000

/**
 * A warning the person must see before going on: scrolls to it and keeps `ready` false until it
 * is on screen. `warning` is any object that changes each time the warning is raised again;
 * null when there is none.
 */
export function useRevealWarning(warning: object | null) {
  const [node, attach] = useState<HTMLElement | null>(null)
  const [seen, setSeen] = useState<object | null>(null)

  useEffect(() => {
    if (!warning || !node) return
    let reading: number | undefined
    const done = () => setSeen(warning)
    const limit = window.setTimeout(done, LIMIT_MS)
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && reading === undefined)
          reading = window.setTimeout(done, READ_MS)
      },
      { threshold: 0.6 },
    )
    observer.observe(node)
    // After the card's entrance animation, so it scrolls to where it really ends up.
    const scroll = window.setTimeout(
      () => node.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      120,
    )
    return () => {
      observer.disconnect()
      window.clearTimeout(limit)
      window.clearTimeout(scroll)
      window.clearTimeout(reading)
    }
  }, [warning, node])

  return { attach, ready: !warning || seen === warning }
}
