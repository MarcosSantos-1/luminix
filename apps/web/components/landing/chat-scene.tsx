'use client'

import Image from 'next/image'
import { CheckCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Scene } from '../../lib/feature-scenes'
import './chat-scene.css'

const STEP_MS = 1500
const HOLD_MS = 2800

/** WhatsApp's *bold*, as the messages are written by the API. */
const rich = (text: string) =>
  text.split(/\*([^*\n]+)\*/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))

/** Messages appear one by one while visible; then the next scene (or the same one) restarts. */
export function ChatScenes({ scenes }: { scenes: Scene[] }) {
  const [index, setIndex] = useState(0)
  const [shown, setShown] = useState(0)
  const [visible, setVisible] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const scene = scenes[index]!

  useEffect(() => {
    const element = root.current
    if (!element) return
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      {
        threshold: 0.35,
      },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const done = shown >= scene.messages.length
    // Reduced motion: the whole conversation at once, scenes changing slowly.
    if (reduce && !done) {
      const timer = window.setTimeout(() => setShown(scene.messages.length), 0)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(
      () => {
        if (!done) return setShown(shown + 1)
        setShown(0)
        setIndex((index + 1) % scenes.length)
      },
      done ? HOLD_MS : shown === 0 ? 600 : STEP_MS,
    )
    return () => window.clearTimeout(timer)
  }, [visible, shown, index, scene.messages.length, scenes.length])

  return (
    <div className="cs" ref={root}>
      <figure className="cs-stage">
        <Image src={scene.photo} alt={scene.photoAlt} fill sizes="(min-width: 960px) 780px, 92vw" />
        <div className="cs-shade" aria-hidden />
        <figcaption className="cs-title">
          <span className="cs-step">
            <b>{index + 1}</b> {scene.step}
          </span>
          <strong>{scene.title}</strong>
        </figcaption>
        <div className="cs-phone" aria-live="polite">
          <header>
            {scene.chat.initial ? (
              <span className="cs-avatar" aria-hidden>
                {scene.chat.initial}
              </span>
            ) : (
              <Image
                className="cs-avatar"
                src="/brand/app-icon-192.png"
                alt=""
                width={36}
                height={36}
              />
            )}
            <span className="cs-who">
              <strong>{scene.chat.name}</strong>
              <small>{scene.chat.status}</small>
            </span>
            {scene.chat.badge ? <span className="cs-badge">{scene.chat.badge}</span> : null}
          </header>
          <ol className="cs-messages">
            {scene.messages.slice(0, shown).map((message, position) => (
              <li key={`${index}-${position}`} data-from={message.from}>
                <p>{rich(message.text)}</p>
                {message.card ? (
                  <span className="cs-card" data-tone={message.card.tone ?? 'pink'}>
                    <strong>{message.card.title}</strong>
                    <small>{message.card.detail}</small>
                  </span>
                ) : null}
                {message.from === 'out' ? (
                  <CheckCheck size={13} aria-hidden className="cs-read" />
                ) : null}
              </li>
            ))}
            {shown < scene.messages.length && shown > 0 ? (
              <li data-from={scene.messages[shown]!.from} className="cs-typing" aria-hidden>
                <i />
                <i />
                <i />
              </li>
            ) : null}
          </ol>
        </div>
      </figure>
      {scenes.length > 1 ? (
        <div className="cs-tabs" role="tablist" aria-label="Exemplos">
          {scenes.map((item, position) => (
            <button
              key={item.title}
              type="button"
              role="tab"
              aria-selected={position === index}
              onClick={() => {
                setIndex(position)
                setShown(0)
              }}
            >
              {item.step}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
