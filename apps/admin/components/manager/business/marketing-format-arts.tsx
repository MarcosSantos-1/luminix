'use client'

import { Button } from '@heroui/react'
import { Wand } from 'lucide-react'
import { pending, statusText, type FormatId } from './marketing-engine-model'
import { ZoomImage } from './marketing-lightbox'
import { promotionFormats, type PromotionArt } from './marketing-promotion-arts'

/**
 * The images of a promotion or package, one box per place they go: what already exists (opens
 * large) and the button that makes one, or another.
 */
export function FormatArts({
  name,
  arts,
  canCreate,
  disabled,
  onCreate,
}: {
  name: string
  arts: PromotionArt[]
  canCreate: boolean
  disabled: boolean
  onCreate: (formats: FormatId[]) => void
}) {
  return (
    <div className="promo-formats">
      {promotionFormats.map((format) => {
        const here = arts.filter((art) => art.format === format.id)
        const making = here.some((art) => pending(art.status))
        return (
          <section key={format.id} aria-label={format.label}>
            <header>
              <strong>{format.label}</strong>
              <small>
                {making
                  ? 'Gerando…'
                  : here.length
                    ? `✓ ${here.length === 1 ? 'Já tem uma pronta' : `${here.length} prontas`}`
                    : 'Ainda não tem'}
              </small>
            </header>
            {here.length ? (
              <ul>
                {here.map((art) => (
                  <li key={art.id} style={{ aspectRatio: format.ratio }}>
                    {art.thumbUrl ? (
                      <ZoomImage
                        src={art.thumbUrl}
                        full={art.imageUrl}
                        alt={`${name} · ${format.label}`}
                      />
                    ) : (
                      <span>{statusText[art.status]}</span>
                    )}
                    {art.appBanner === 'approved' && !art.archived ? <em>No app</em> : null}
                    {art.archived ? <em>Arquivado</em> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {canCreate ? (
              <Button
                size="sm"
                variant="secondary"
                isDisabled={disabled || making}
                onPress={() => onCreate([format.id])}
              >
                <Wand size={14} aria-hidden /> {here.length ? 'Gerar outra' : 'Gerar'}
              </Button>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}

/** Small thumbnails for a card, with where each one goes. */
export function ArtStrip({ arts }: { arts: PromotionArt[] }) {
  if (!arts.some((art) => art.thumbUrl)) return null
  return (
    <ul className="promo-card-arts" aria-label="Imagens prontas">
      {promotionFormats.flatMap((format) =>
        arts
          .filter((art) => art.format === format.id && art.thumbUrl)
          .map((art) => (
            <li key={art.id} title={format.label}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={art.thumbUrl!} alt={format.label} loading="lazy" />
              <small>{format.label.split(' · ').at(-1)}</small>
            </li>
          )),
      )}
    </ul>
  )
}
