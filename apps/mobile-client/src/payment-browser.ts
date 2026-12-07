import * as WebBrowser from 'expo-web-browser'

/**
 * Opens Stripe's payment page in the app's own secure browser (a sheet over the app, not
 * Safari/Chrome). It closes by itself when Stripe sends her back (luminix://…) or when she closes
 * it; the screen then reloads and shows what happened.
 */
export async function openPayment(url: string): Promise<'paid' | 'closed' | 'failed'> {
  try {
    const result = await WebBrowser.openAuthSessionAsync(url, 'luminix://')
    return result.type === 'success' && result.url.includes('pagamento=ok') ? 'paid' : 'closed'
  } catch {
    return 'failed'
  }
}
