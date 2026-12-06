'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ClinicPortal } from './clinic-portal'
import Image from 'next/image'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'

/**
 * Photos of the space. `masonry` lays them out like a mural (any height); a tap opens a viewer
 * with previous/next/close. Photos are never opened as files (no download link).
 */
export function ClinicGalleryGrid({
  photos,
  name,
  masonry = false,
}: {
  photos: string[]
  name: string
  masonry?: boolean
}) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <div className={masonry ? 'clinic-gallery-masonry' : 'clinic-gallery-grid'}>
        {photos.map((url, index) => (
          <button
            type="button"
            key={url}
            className="clinic-gallery-item"
            onClick={() => setOpen(index)}
            onContextMenu={(event) => event.preventDefault()}
            aria-label={`Ver foto ${index + 1} de ${photos.length}`}
          >
            <Image
              src={url}
              alt={`Foto ${index + 1} da galeria de ${name}`}
              width={600}
              height={masonry ? 800 : 600}
              draggable={false}
              unoptimized
            />
          </button>
        ))}
      </div>
      {open !== null ? (
        <Viewer photos={photos} name={name} start={open} onClose={() => setOpen(null)} />
      ) : null}
    </>
  )
}

function Viewer({
  photos,
  name,
  start,
  onClose,
}: {
  photos: string[]
  name: string
  start: number
  onClose: () => void
}) {
  const [index, setIndex] = useState(start)
  const touch = useRef<number | null>(null)
  const go = useCallback(
    (step: number) => setIndex((current) => (current + step + photos.length) % photos.length),
    [photos.length],
  )
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight') go(1)
      if (event.key === 'ArrowLeft') go(-1)
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [go, onClose])

  return (
    <ClinicPortal>
      <div
        className="clinic-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={`Fotos de ${name}`}
        onClick={onClose}
        onTouchStart={(event) => (touch.current = event.touches[0]?.clientX ?? null)}
        onTouchEnd={(event) => {
          const from = touch.current
          const to = event.changedTouches[0]?.clientX
          touch.current = null
          if (from == null || to == null || Math.abs(to - from) < 40) return
          go(to < from ? 1 : -1)
        }}
      >
        <header className="clinic-viewer-bar" onClick={(event) => event.stopPropagation()}>
          <span>
            {index + 1} / {photos.length}
          </span>
          <button type="button" onClick={onClose} aria-label="Fechar">
            <X size={22} aria-hidden />
          </button>
        </header>
        <figure className="clinic-viewer-photo" key={photos[index]}>
          <Image
            src={photos[index]}
            alt={`Foto ${index + 1} da galeria de ${name}`}
            fill
            sizes="100vw"
            draggable={false}
            unoptimized
            onClick={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
          />
        </figure>
        {photos.length > 1 ? (
          <>
            <button
              type="button"
              className="clinic-viewer-nav is-prev"
              aria-label="Foto anterior"
              onClick={(event) => {
                event.stopPropagation()
                go(-1)
              }}
            >
              <ChevronLeft size={26} aria-hidden />
            </button>
            <button
              type="button"
              className="clinic-viewer-nav is-next"
              aria-label="Próxima foto"
              onClick={(event) => {
                event.stopPropagation()
                go(1)
              }}
            >
              <ChevronRight size={26} aria-hidden />
            </button>
            <div className="clinic-viewer-dots" aria-hidden>
              {photos.map((url, position) => (
                <span key={url} data-on={position === index || undefined} />
              ))}
            </div>
          </>
        ) : null}
      </div>
    </ClinicPortal>
  )
}
