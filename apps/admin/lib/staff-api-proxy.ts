// Fixed route allowlist; input cannot choose a host, identity, permission or arbitrary API path.
export async function staffApiGet(
  request: Request,
  path:
    | `/clinics/${string}/publication`
    | `/clinics/${string}/showcase`
    | `/clinics/${string}/client-app`
    | `/clinics/${string}/showcase/preview`
    | `/clinics/${string}/profile`
    | `/clinics/${string}/booking-rules`
    | `/clinics/${string}/slug`
    | `/clinics/${string}/account`
    | `/clinics/${string}/closures`
    | `/clinics/${string}/team`
    | `/clinics/${string}/staff`
    | `/clinics/${string}/access-levels`
    | `/clinics/${string}/billing`
    | `/clinics/${string}/library`
    | `/clinics/${string}/library/items`
    | `/clinics/${string}/catalog`
    | `/clinics/${string}/dashboard`
    | `/clinics/${string}/finance`
    | `/clinics/${string}/reports`
    | `/clinics/${string}/marketing`
    | `/clinics/${string}/inventory`
    | `/clinics/${string}/activity`
    | `/clinics/${string}/notices`
    | `/clinics/${string}/announcements`
    | `/clinics/${string}/search`
    | `/clinics/${string}/payments/connect`
    | `/clinics/${string}/payments/in-app`
    | '/auth/clinics'
    | '/address/geocode'
    | `/address/postal-code/${string}`
    | `/clinics/${string}/context`
    | `/clinics/${string}/settings`
    | `/clinics/${string}/overview`
    | `/clinics/${string}/first-steps`
    | `/clinics/${string}/onboarding`
    | `/clinics/${string}/clients`
    | `/clinics/${string}/clients/${string}`
    | `/clinics/${string}/contacts`
    | `/clinics/${string}/agenda`,
  options?: { query?: Record<string, string> },
) {
  const headers = { 'Cache-Control': 'no-store' }
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer [^\s,]{1,8192}$/i.test(authorization))
    return Response.json({ error: 'Authentication required' }, { status: 401, headers })
  try {
    const base = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL
    if (!base) throw new Error('API unavailable')
    const url = new URL(path, base)
    if (
      url.protocol !== 'https:' &&
      !(process.env.NODE_ENV !== 'production' && url.hostname === 'localhost')
    )
      throw new Error('Invalid API URL')
    if (options?.query) {
      for (const [key, value] of Object.entries(options.query)) url.searchParams.set(key, value)
    }
    if (path === '/auth/clinics') {
      const after = new URL(request.url).searchParams.get('after')
      if (after) {
        if (!/^[0-9a-f-]{36}$/i.test(after))
          return Response.json({ error: 'Invalid cursor' }, { status: 400, headers })
        url.searchParams.set('after', after)
      }
    } else if (path.endsWith('/clients')) {
      const source = new URL(request.url).searchParams
      for (const key of ['q', 'status']) {
        const value = source.get(key)
        if (value) url.searchParams.set(key, value)
      }
    } else if (path.endsWith('/contacts')) {
      const q = new URL(request.url).searchParams.get('q')?.slice(0, 120)
      if (q) url.searchParams.set('q', q)
    } else if (path.endsWith('/activity')) {
      const source = new URL(request.url).searchParams
      const view = source.get('view')
      const entity = source.get('entity')
      const before = source.get('before')
      if (view === 'archived') url.searchParams.set('view', 'archived')
      if (entity && /^[a-z_]{3,40}$/.test(entity)) url.searchParams.set('entity', entity)
      if (before && !Number.isNaN(Date.parse(before))) url.searchParams.set('before', before)
    } else if (path.endsWith('/search')) {
      const q = new URL(request.url).searchParams.get('q')?.slice(0, 80) ?? ''
      url.searchParams.set('q', q)
    } else if (path.endsWith('/finance') || path.endsWith('/appointments')) {
      const month = new URL(request.url).searchParams.get('month')
      if (month && /^\d{4}-\d{2}$/.test(month)) url.searchParams.set('month', month)
    } else if (path.endsWith('/reports')) {
      const source = new URL(request.url).searchParams
      for (const key of ['from', 'to']) {
        const value = source.get(key)
        if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) url.searchParams.set(key, value)
      }
    } else if (path.endsWith('/library/items')) {
      const source = new URL(request.url).searchParams
      const folder = source.get('folder')
      if (folder && /^[0-9a-f-]{36}$/i.test(folder)) url.searchParams.set('folder', folder)
      if (source.get('trash') === '1') url.searchParams.set('trash', '1')
    } else if (path.endsWith('/slug')) {
      const source = new URL(request.url).searchParams
      const check = source.get('check')
      const from = source.get('from')
      if (check) url.searchParams.set('check', check.slice(0, 40))
      if (from) url.searchParams.set('from', from.slice(0, 160))
    } else if (path.endsWith('/marketing/posts')) {
      const source = new URL(request.url).searchParams
      for (const key of ['from', 'to']) {
        const value = source.get(key)
        if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) url.searchParams.set(key, value)
      }
    } else if (path.endsWith('/closures')) {
      const source = new URL(request.url).searchParams
      const professionalId = source.get('professionalId')
      if (professionalId && /^[0-9a-f-]{36}$/i.test(professionalId))
        url.searchParams.set('professionalId', professionalId)
      if (source.get('history') === '1') url.searchParams.set('history', '1')
    } else if (path.endsWith('/agenda')) {
      const source = new URL(request.url).searchParams
      for (const key of ['from', 'to']) {
        const value = source.get(key)
        if (value) url.searchParams.set(key, value)
      }
    }
    const response = await fetch(url, {
      headers: { authorization },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(path.endsWith('/payments/connect') ? 30_000 : 15_000),
    })
    if (!response.ok) {
      return Response.json(
        { error: 'Access unavailable' },
        {
          status: [400, 401, 403, 404, 429].includes(response.status) ? response.status : 503,
          headers,
        },
      )
    }
    return Response.json(await response.json(), { headers })
  } catch {
    return Response.json({ error: 'API unavailable' }, { status: 503, headers })
  }
}

export async function staffApiWrite(
  request: Request,
  path:
    | `/clinics/${string}/publication`
    | `/clinics/${string}/showcase`
    | `/clinics/${string}/client-app`
    | `/clinics/${string}/onboarding`
    | `/clinics/${string}/payments/connect/session`
    | `/clinics/${string}/payments/in-app`
    | `/clinics/${string}/payments/package-mode`
    | `/clinics/${string}/payments/guide-done`
    | `/clinics/${string}/onboarding/complete`
    | `/clinics/${string}/clients`
    | `/clinics/${string}/contacts`
    | `/clinics/${string}/appointments`
    | `/clinics/${string}/closures`
    | `/clinics/${string}/availability`
    | `/clinics/${string}/schedule-plan`
    | `/clinics/${string}/holiday-defaults`
    | `/clinics/${string}/theme`
    | `/clinics/${string}/space-kind`
    | `/clinics/${string}/profile`
    | `/clinics/${string}/booking-rules`
    | `/clinics/${string}/slug`
    | `/clinics/${string}/account`
    | `/clinics/${string}/staff`
    | `/clinics/${string}/staff/${string}`
    | `/clinics/${string}/access-levels`
    | `/clinics/${string}/home-service`
    | `/clinics/${string}/team/${string}`
    | `/clinics/${string}/team/${string}/archive`
    | `/clinics/${string}/library/folders`
    | `/clinics/${string}/library/folders/${string}`
    | `/clinics/${string}/library/items`
    | `/clinics/${string}/library/items/${string}`
    | `/clinics/${string}/library/client-folder`
    | `/clinics/${string}/business/${string}`
    | `/clinics/${string}/media`
    | `/clinics/${string}/media/${string}/finalize`,
) {
  const headers = { 'Cache-Control': 'no-store' }
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer [^\s,]{1,8192}$/i.test(authorization))
    return Response.json({ error: 'Authentication required' }, { status: 401, headers })
  try {
    const base = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL
    if (!base) throw new Error('API unavailable')
    const url = new URL(path, base)
    if (
      url.protocol !== 'https:' &&
      !(process.env.NODE_ENV !== 'production' && url.hostname === 'localhost')
    )
      throw new Error('Invalid API URL')
    const body = await request.text()
    if (body.length > 131072)
      return Response.json({ error: 'Payload too large' }, { status: 413, headers })
    const response = await fetch(url, {
      method: request.method,
      // Fastify refuses an empty body labelled JSON, so a bodyless write goes as "{}".
      headers: { authorization, 'Content-Type': 'application/json' },
      body: body || '{}',
      cache: 'no-store',
      redirect: 'error',
      // Captions and re-composing a piece take longer than a normal save.
      signal: AbortSignal.timeout(
        // Joining a video's pieces takes as long as a large one.
        path.includes('/marketing/videos/') ||
          path.endsWith('/payments/connect/session') ||
          path.includes('/marketing/ai/')
          ? 45_000
          : 15_000,
      ),
    })
    if (!response.ok) {
      const responseBody = await response.json().catch(() => ({ error: 'Request failed' }))
      return Response.json(responseBody, {
        status: [400, 401, 402, 403, 409, 413, 429].includes(response.status)
          ? response.status
          : 503,
        headers,
      })
    }
    return Response.json(await response.json(), { headers })
  } catch {
    return Response.json({ error: 'API unavailable' }, { status: 503, headers })
  }
}

/** One piece of a video upload: raw bytes, under the host's request limit. */
export async function staffApiChunkWrite(
  request: Request,
  path: `/clinics/${string}/marketing/videos/${string}`,
) {
  const headers = { 'Cache-Control': 'no-store' }
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer [^s,]{1,8192}$/i.test(authorization))
    return Response.json({ error: 'Authentication required' }, { status: 401, headers })
  try {
    const base = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL
    if (!base) throw new Error('API unavailable')
    const url = new URL(path, base)
    if (
      url.protocol !== 'https:' &&
      !(process.env.NODE_ENV !== 'production' && url.hostname === 'localhost')
    )
      throw new Error('Invalid API URL')
    const body = await request.arrayBuffer()
    if (body.byteLength > 3_500_000)
      return Response.json({ error: 'Payload too large' }, { status: 413, headers })
    const response = await fetch(url, {
      method: 'PUT',
      headers: { authorization, 'Content-Type': 'application/octet-stream' },
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    })
    return Response.json(await response.json().catch(() => ({})), {
      status: response.ok
        ? response.status
        : [400, 401, 403, 404, 413, 429].includes(response.status)
          ? response.status
          : 503,
      headers,
    })
  } catch {
    return Response.json({ error: 'API unavailable' }, { status: 503, headers })
  }
}

export async function staffApiImageWrite(
  request: Request,
  path: `/clinics/${string}/media/${string}/${'small' | 'large'}`,
) {
  const headers = { 'Cache-Control': 'no-store' }
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer [^\s,]{1,8192}$/i.test(authorization))
    return Response.json({ error: 'Authentication required' }, { status: 401, headers })
  const type = request.headers.get('content-type') ?? ''
  if (!['image/webp', 'image/png', 'image/jpeg'].includes(type))
    return Response.json({ error: 'Invalid image' }, { status: 400, headers })
  try {
    const base = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL
    if (!base) throw new Error('API unavailable')
    const url = new URL(path, base)
    if (
      url.protocol !== 'https:' &&
      !(process.env.NODE_ENV !== 'production' && url.hostname === 'localhost')
    )
      throw new Error('Invalid API URL')
    const body = await request.arrayBuffer()
    if (body.byteLength > 2_500_000)
      return Response.json({ error: 'Payload too large' }, { status: 413, headers })
    const response = await fetch(url, {
      method: 'PUT',
      headers: { authorization, 'Content-Type': type },
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    const responseBody = await response.json().catch(() => ({ error: 'Request failed' }))
    return Response.json(responseBody, {
      status: response.ok
        ? response.status
        : [400, 401, 402, 403, 409, 413, 429].includes(response.status)
          ? response.status
          : 503,
      headers,
    })
  } catch {
    return Response.json({ error: 'API unavailable' }, { status: 503, headers })
  }
}

/** Onboarding AI: a photo or document as base64, answered after a slow model call. */
export async function staffApiAiWrite(
  request: Request,
  path: `/clinics/${string}/onboarding/${'logo-ai' | 'service-import' | 'descriptions-ai'}`,
) {
  const headers = { 'Cache-Control': 'no-store' }
  const authorization = request.headers.get('authorization') ?? ''
  if (!/^Bearer [^\s,]{1,8192}$/i.test(authorization))
    return Response.json({ error: 'Authentication required' }, { status: 401, headers })
  try {
    const base = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL
    if (!base) throw new Error('API unavailable')
    const url = new URL(path, base)
    if (
      url.protocol !== 'https:' &&
      !(process.env.NODE_ENV !== 'production' && url.hostname === 'localhost')
    )
      throw new Error('Invalid API URL')
    const body = await request.text()
    if (body.length > 4_300_000)
      return Response.json({ error: 'Payload too large' }, { status: 413, headers })
    const response = await fetch(url, {
      method: 'POST',
      headers: { authorization, 'Content-Type': 'application/json' },
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(170_000),
    })
    const responseBody = await response.json().catch(() => ({ error: 'Request failed' }))
    return Response.json(responseBody, {
      status: response.ok
        ? response.status
        : [400, 401, 402, 403, 409, 413, 429].includes(response.status)
          ? response.status
          : 503,
      headers,
    })
  } catch {
    return Response.json({ error: 'API unavailable' }, { status: 503, headers })
  }
}
