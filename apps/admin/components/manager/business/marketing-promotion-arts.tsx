'use client'

import { useEffect } from 'react'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { pending, type Campaign, type FormatId, type Piece } from './marketing-engine-model'

export const promotionFormats: { id: FormatId; label: string; ratio: string }[] = [
  { id: 'portrait', label: 'Instagram · Feed', ratio: '4 / 5' },
  { id: 'story', label: 'Instagram · Stories', ratio: '9 / 16' },
  { id: 'square', label: 'WhatsApp · Post', ratio: '1 / 1' },
  { id: 'banner', label: 'Banner do app', ratio: '2 / 1' },
]

export type PromotionArt = Piece & { title: string }

/** Every AI image made for each promotion, newest first. Refreshes while one is being made. */
export function usePromotionArts(api: ClinicApi) {
  const list = useClinicResource<{ campaigns: Campaign[] }>(api, 'marketing/ai/campaigns')
  const campaigns = list.data?.campaigns ?? []
  const working = campaigns.some(
    (campaign) =>
      (campaign.promotionId || campaign.packageId) &&
      campaign.pieces.some((piece) => pending(piece.status)),
  )
  const { reload } = list
  useEffect(() => {
    if (!working) return
    const timer = window.setInterval(reload, 5000)
    return () => window.clearInterval(timer)
  }, [working, reload])
  const piecesOf = (list: Campaign[]): PromotionArt[] =>
    list
      .flatMap((campaign) => campaign.pieces.map((piece) => ({ ...piece, title: campaign.title })))
      .filter((piece) => piece.status !== 'failed')
  const artsOf = (promotionId: string) =>
    piecesOf(campaigns.filter((campaign) => campaign.promotionId === promotionId))
  const artsOfPackage = (packageId: string) =>
    piecesOf(campaigns.filter((campaign) => campaign.packageId === packageId))
  return { artsOf, artsOfPackage, reload }
}
