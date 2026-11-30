/** Browser push (ADR-041): service worker + PushManager subscription, sent to the API. */
export type PushState = 'unsupported' | 'denied' | 'off' | 'on'

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

function keyBytes(base64: string) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

async function registration() {
  return navigator.serviceWorker.register('/sw-push.js', { scope: '/' })
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const current = await navigator.serviceWorker.getRegistration('/')
  const subscription = await current?.pushManager.getSubscription()
  return subscription && Notification.permission === 'granted' ? 'on' : 'off'
}

/** Asks permission (must run from a click) and returns the subscription to store in the API. */
export async function subscribePush(publicKey: string) {
  if (!pushSupported()) throw new Error('unsupported')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('denied')
  const worker = await registration()
  await navigator.serviceWorker.ready
  const existing = await worker.pushManager.getSubscription()
  const subscription =
    existing ??
    (await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }))
  const json = subscription.toJSON() as {
    endpoint: string
    keys: { p256dh: string; auth: string }
  }
  return { kind: 'web' as const, endpoint: json.endpoint, keys: json.keys }
}

export async function unsubscribePush() {
  const current = await navigator.serviceWorker.getRegistration('/')
  const subscription = await current?.pushManager.getSubscription()
  if (!subscription) return null
  const endpoint = subscription.endpoint
  await subscription.unsubscribe()
  return endpoint
}
