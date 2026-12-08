import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'

// Instagram API with Instagram Login (ADR-053): the space authorizes on Instagram itself; Luminix
// never sees the password. Request URLs and bodies carry secrets: never log them.

export type InstagramAccount = {
  userId: string
  username: string
  token: string
  expiresAt: Date
}
export type Target = 'feed' | 'story'

export type Instagram = {
  authorizeUrl(state: string): string
  connect(code: string): Promise<InstagramAccount>
  refresh(token: string): Promise<{ token: string; expiresAt: Date }>
  publish(post: {
    userId: string
    token: string
    imageUrl: string
    target: Target
    caption?: string
  }): Promise<string>
  seal(token: string): string
  open(cipher: string): string
  /** Ties the return from Instagram to who asked and for which space. */
  sign(value: string): string
}

export class InstagramError extends Error {
  constructor(
    readonly reason: 'account' | 'expired' | 'rejected' | 'unavailable' | 'unknown',
    message: string = reason,
  ) {
    super(message)
  }
}

const graph = 'https://graph.instagram.com'
const version = 'v25.0'

type Json = Record<string, unknown> & {
  error?: { code?: number; message?: string }
  data?: Record<string, unknown>[]
}

async function call(url: URL | string, init?: RequestInit): Promise<Json> {
  let response: Response
  try {
    response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      ...init,
    })
  } catch {
    throw new InstagramError('unavailable')
  }
  const body = (await response.json().catch(() => ({}))) as Json
  if (!response.ok)
    throw new InstagramError(
      body.error?.code === 190 ? 'expired' : response.status >= 500 ? 'unavailable' : 'rejected',
      `Instagram ${response.status}/${body.error?.code ?? ''}: ${body.error?.message ?? ''}`,
    )
  return body
}

const expiry = (seconds: unknown) => new Date(Date.now() + Number(seconds || 3600) * 1000)

export function instagramConfig(
  env = process.env,
  wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
): Instagram | undefined {
  const {
    INSTAGRAM_APP_ID: appId,
    INSTAGRAM_APP_SECRET: secret,
    INSTAGRAM_TOKEN_KEY: tokenKey,
    ADMIN_APP_ORIGIN: origin,
  } = env
  if (!appId && !secret) return undefined
  if (!appId || !secret || !origin || (tokenKey?.length ?? 0) < 32)
    throw new Error('Incomplete Instagram configuration')
  const redirect = `${origin}/instagram/retorno`
  const key = createHash('sha256').update(tokenKey!).digest()

  return {
    authorizeUrl(state) {
      const url = new URL('https://www.instagram.com/oauth/authorize')
      url.search = new URLSearchParams({
        client_id: appId,
        redirect_uri: redirect,
        response_type: 'code',
        scope: 'instagram_business_basic,instagram_business_content_publish',
        state,
      }).toString()
      return url.toString()
    },
    async connect(code) {
      const short = await call('https://api.instagram.com/oauth/access_token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: appId,
          client_secret: secret,
          grant_type: 'authorization_code',
          redirect_uri: redirect,
          code,
        }),
      })
      const granted = short.data?.[0] ?? short
      const exchange = new URL(`${graph}/access_token`)
      exchange.search = new URLSearchParams({
        grant_type: 'ig_exchange_token',
        client_secret: secret,
        access_token: String(granted.access_token),
      }).toString()
      const long = await call(exchange)
      const token = String(long.access_token)
      const me = await call(`${graph}/${version}/me?fields=user_id,username,account_type`, {
        headers: { authorization: `Bearer ${token}` },
      })
      // Only Business and Creator accounts can publish through the API.
      if (!/^[0-9]+$/.test(String(me.user_id ?? '')) || me.account_type === 'PERSONAL')
        throw new InstagramError('account')
      return {
        userId: String(me.user_id),
        username: String(me.username).slice(0, 60),
        token,
        expiresAt: expiry(long.expires_in),
      }
    },
    async refresh(token) {
      const url = new URL(`${graph}/refresh_access_token`)
      url.search = new URLSearchParams({
        grant_type: 'ig_refresh_token',
        access_token: token,
      }).toString()
      const body = await call(url)
      return { token: String(body.access_token), expiresAt: expiry(body.expires_in) }
    },
    async publish({ userId, token, imageUrl, target, caption }) {
      const headers = { authorization: `Bearer ${token}` }
      const container = await call(`${graph}/${version}/${userId}/media`, {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          image_url: imageUrl,
          // Stories take no caption through the API.
          ...(target === 'story' ? { media_type: 'STORIES' } : { caption: caption ?? '' }),
        }),
      })
      // Instagram downloads the image before it can be published.
      for (let attempt = 0; ; attempt++) {
        const state = await call(`${graph}/${version}/${String(container.id)}?fields=status_code`, {
          headers,
        })
        if (state.status_code === 'FINISHED') break
        if (state.status_code === 'ERROR' || state.status_code === 'EXPIRED')
          throw new InstagramError('rejected', 'Instagram could not process the image')
        if (attempt >= 10) throw new InstagramError('unavailable', 'Instagram still processing')
        await wait(2000)
      }
      try {
        const published = await call(`${graph}/${version}/${userId}/media_publish`, {
          method: 'POST',
          headers,
          body: new URLSearchParams({ creation_id: String(container.id) }),
        })
        return String(published.id)
      } catch (error) {
        // Without an answer the post may be live: never report it as simply failed.
        if (error instanceof InstagramError && error.reason === 'unavailable')
          throw new InstagramError('unknown', error.message)
        throw error
      }
    },
    seal(token) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
      return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url')).join('.')
    },
    open(sealed) {
      const [iv, tag, data] = sealed.split('.').map((part) => Buffer.from(part, 'base64url'))
      const decipher = createDecipheriv('aes-256-gcm', key, iv!)
      decipher.setAuthTag(tag!)
      return Buffer.concat([decipher.update(data!), decipher.final()]).toString('utf8')
    },
    sign: (value) => createHmac('sha256', key).update(value).digest('base64url'),
  }
}
