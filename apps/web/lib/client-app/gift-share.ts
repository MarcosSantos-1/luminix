import type { Gift } from './types'

export function giftShareText(gift: Gift, spaceName: string) {
  const name = gift.recipientName.split(' ')[0]
  return `${name}, tenho um presente para você: ${gift.packageName} no ${spaceName}. Abra o link para ver e resgatar: ${gift.url}`
}

const key = (gift: Gift) => `luminix.gift-sent.${gift.id}`

/** Remembered on this device only. The link is stored, so a new link counts as not sent. */
export function markGiftSent(gift: Gift) {
  try {
    if (gift.url) window.localStorage.setItem(key(gift), gift.url)
  } catch {
    // Without storage the gift just stays on the home a little longer.
  }
}

/** Sent from this device, or already opened by whoever received it. */
export function giftWasSent(gift: Gift) {
  if (gift.openedAt) return true
  try {
    return window.localStorage.getItem(key(gift)) === gift.url
  } catch {
    return false
  }
}

/** Gifts she bought that still ask something of her: paying, or sending the link. */
export function pendingGifts(gifts: Gift[]) {
  return gifts.filter(
    (gift) =>
      gift.status === 'awaiting' || (gift.status === 'ready' && gift.url && !giftWasSent(gift)),
  )
}
