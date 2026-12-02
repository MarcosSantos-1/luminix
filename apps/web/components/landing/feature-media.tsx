'use client'

import Image from 'next/image'
import { ChevronLeft, ChevronRight, Expand, X } from 'lucide-react'
import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import type { Feature, FeatureImage, FeatureMedia } from '../../lib/features'

type Item =
  ({ kind: 'image' } & FeatureImage) | { kind: 'clip'; src: string; poster: string; alt: string }

/** Nada de "Salvar imagem como…", arrastar para a área de trabalho ou baixar o vídeo. */
const guard = {
  onContextMenu: (event: SyntheticEvent) => event.preventDefault(),
  onDragStart: (event: SyntheticEvent) => event.preventDefault(),
}

function itemsOf(media: FeatureMedia | undefined, gallery: FeatureImage[] = []): Item[] {
  const first: Item[] =
    media?.type === 'clip'
      ? [{ kind: 'clip', src: media.src, poster: media.poster, alt: media.alt }]
      : media && media.type !== 'video'
        ? [{ kind: 'image', src: media.src, alt: media.alt }]
        : []
  return [...first, ...gallery.map((item) => ({ kind: 'image' as const, ...item }))]
}

/**
 * Capturas e clipes de um tópico. Tocar abre um visualizador simples (fecha no X, no Esc ou
 * fora da imagem; setas passam entre as imagens do tópico). Sem links para o arquivo.
 */
export function FeatureMediaViewer({ feature }: { feature: Feature }) {
  const items = itemsOf(feature.media, feature.gallery)
  const [open, setOpen] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const hasMain = feature.media && feature.media.type !== 'video'
  const galleryStart = hasMain ? 1 : 0

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open !== null && !element.open) element.showModal()
    if (open === null && element.open) element.close()
  }, [open])

  const move = (step: number) =>
    setOpen((current) =>
      current === null ? current : (current + step + items.length) % items.length,
    )

  const current = open === null ? null : items[open]

  return (
    <>
      {feature.media?.type === 'video' ? (
        <div className="docs-media">
          <iframe
            src={feature.media.src}
            title={feature.media.title}
            loading="lazy"
            allowFullScreen
          />
        </div>
      ) : feature.media?.type === 'clip' ? (
        <button
          type="button"
          className="docs-media docs-zoom"
          aria-label={`Ampliar: ${feature.media.alt}`}
          onClick={() => setOpen(0)}
          {...guard}
        >
          <video
            src={feature.media.src}
            poster={feature.media.poster}
            aria-hidden
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            disablePictureInPicture
            controlsList="nodownload noplaybackrate noremoteplayback"
            tabIndex={-1}
          />
          <span className="docs-zoom-hint" aria-hidden>
            <Expand size={15} /> Ampliar
          </span>
        </button>
      ) : feature.media ? (
        <button
          type="button"
          className="docs-media docs-zoom"
          aria-label={`Ampliar: ${feature.media.alt}`}
          onClick={() => setOpen(0)}
          {...guard}
        >
          <Image
            src={feature.media.src}
            alt=""
            width={2400}
            height={1350}
            sizes="(min-width: 960px) 780px, 92vw"
            draggable={false}
            // Capturas já saem em WebP nítido (2400px); reprocessar borraria o texto da interface.
            unoptimized
          />
          <span className="docs-zoom-hint" aria-hidden>
            <Expand size={15} /> Ampliar
          </span>
        </button>
      ) : null}

      {feature.gallery?.length ? (
        <div className="docs-gallery">
          {feature.gallery.map((item, index) => (
            <button
              key={item.src}
              type="button"
              aria-label={`Ampliar: ${item.alt}`}
              onClick={() => setOpen(galleryStart + index)}
              {...guard}
            >
              <Image
                src={item.src}
                alt=""
                width={2400}
                height={1350}
                sizes="380px"
                loading="lazy"
                draggable={false}
                unoptimized
              />
            </button>
          ))}
        </div>
      ) : null}

      <dialog
        ref={dialog}
        className="docs-viewer"
        aria-label={current?.alt ?? 'Visualizador'}
        onClose={() => setOpen(null)}
        onClick={(event) => {
          // Toque fora da imagem (no fundo escuro) fecha.
          if (event.target === event.currentTarget) setOpen(null)
        }}
        onKeyDown={(event) => {
          if (items.length < 2) return
          if (event.key === 'ArrowRight') move(1)
          if (event.key === 'ArrowLeft') move(-1)
        }}
        {...guard}
      >
        {current ? (
          <figure onClick={(event) => event.target === event.currentTarget && setOpen(null)}>
            {current.kind === 'clip' ? (
              <video
                key={current.src}
                src={current.src}
                poster={current.poster}
                autoPlay
                muted
                loop
                playsInline
                controls
                disablePictureInPicture
                controlsList="nodownload noplaybackrate noremoteplayback"
                {...guard}
              />
            ) : (
              <Image
                key={current.src}
                src={current.src}
                alt={current.alt}
                width={2400}
                height={1350}
                sizes="96vw"
                draggable={false}
                unoptimized
                {...guard}
              />
            )}
            <figcaption>
              {current.alt}
              {items.length > 1 ? (
                <span>
                  {(open ?? 0) + 1} de {items.length}
                </span>
              ) : null}
            </figcaption>
          </figure>
        ) : null}
        <button
          type="button"
          className="docs-viewer-close"
          aria-label="Fechar"
          onClick={() => setOpen(null)}
        >
          <X size={22} aria-hidden />
        </button>
        {items.length > 1 ? (
          <>
            <button
              type="button"
              className="docs-viewer-nav is-prev"
              aria-label="Anterior"
              onClick={() => move(-1)}
            >
              <ChevronLeft size={26} aria-hidden />
            </button>
            <button
              type="button"
              className="docs-viewer-nav is-next"
              aria-label="Próxima"
              onClick={() => move(1)}
            >
              <ChevronRight size={26} aria-hidden />
            </button>
          </>
        ) : null}
      </dialog>
    </>
  )
}
