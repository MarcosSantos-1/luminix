'use client'

import { useRef, useState, type ReactNode } from 'react'
import { Play, X } from 'lucide-react'
import { DEMO_VIDEO } from '../../lib/site'

type Variant = keyof typeof DEMO_VIDEO

export function VideoButton({
  children,
  className = 'lp-play',
}: {
  children: ReactNode
  className?: string
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [variant, setVariant] = useState<Variant | null>(null)

  function show() {
    // Celular em pé recebe o vídeo vertical; o resto, o horizontal.
    const portrait = window.matchMedia('(max-width: 767px), (orientation: portrait) and (max-width: 1024px)').matches
    setVariant(portrait ? 'mobile' : 'desktop')
    dialogRef.current?.showModal()
  }

  const video = variant ? DEMO_VIDEO[variant] : null

  return (
    <>
      <button type="button" className={className} onClick={show}>
        <span className="lp-play-icon" aria-hidden>
          <Play size={16} fill="currentColor" />
        </span>
        <span>{children}</span>
      </button>
      <dialog
        ref={dialogRef}
        className={`lp-video-dialog${variant === 'mobile' ? ' is-vertical' : ''}`}
        aria-label="Vídeo de apresentação do Luminix"
        onClose={() => setVariant(null)}
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close()
        }}
      >
        <div className="lp-video-frame">
          <button
            type="button"
            className="lp-video-close"
            aria-label="Fechar vídeo"
            onClick={() => dialogRef.current?.close()}
          >
            <X size={20} aria-hidden />
          </button>
          {video ? (
            <video
              key={video.src}
              src={video.src}
              poster={video.poster}
              controls
              autoPlay
              playsInline
              preload="metadata"
              title="Conheça o Luminix"
            />
          ) : null}
        </div>
      </dialog>
    </>
  )
}
