'use client'

import { Button } from '@heroui/react'
import { ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react'
import { useState } from 'react'
import { QuickModal } from '../quick-modal'

export type LightboxItem = { url: string; label: string; video?: boolean }

/** A picture (or video) as large as the screen allows, with arrows when there are several. */
export function Lightbox({
  items,
  start = 0,
  onClose,
}: {
  items: LightboxItem[]
  start?: number
  onClose: () => void
}) {
  const [index, setIndex] = useState(start)
  const item = items[index]
  if (!item) return null
  const move = (step: number) => setIndex((index + step + items.length) % items.length)
  return (
    <QuickModal
      isOpen
      size="xl"
      className="mk-modal mk-lightbox"
      onOpenChange={(open) => !open && onClose()}
      title={item.label}
      subtitle={items.length > 1 ? `${index + 1} de ${items.length}` : undefined}
      footer={
        items.length > 1 ? (
          <>
            <Button variant="secondary" onPress={() => move(-1)}>
              <ChevronLeft size={17} aria-hidden /> Anterior
            </Button>
            <Button variant="secondary" onPress={() => move(1)}>
              Próxima <ChevronRight size={17} aria-hidden />
            </Button>
          </>
        ) : undefined
      }
    >
      {item.video ? (
        <video key={item.url} src={item.url} controls autoPlay playsInline />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- signed private URL
        <img src={item.url} alt={item.label} />
      )}
    </QuickModal>
  )
}

/** An image that grows a little under the mouse and opens large on click or tap. */
export function ZoomImage({
  src,
  full,
  alt,
  className,
}: {
  src: string
  full?: string | null
  alt: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className={['mk-zoom', className].filter(Boolean).join(' ')}
        aria-label={`Ampliar: ${alt}`}
        onClick={() => setOpen(true)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- signed private URL */}
        <img src={src} alt={alt} loading="lazy" />
        <span aria-hidden>
          <Maximize2 size={16} />
        </span>
      </button>
      {open ? (
        <Lightbox items={[{ url: full || src, label: alt }]} onClose={() => setOpen(false)} />
      ) : null}
    </>
  )
}
