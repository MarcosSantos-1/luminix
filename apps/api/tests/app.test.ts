import { afterEach, describe, expect, it } from 'vitest'

import { buildApp } from '../src/app.js'
import { requireTenantContext } from '../src/shared/tenant/tenant-context.js'

const apps: Awaited<ReturnType<typeof buildApp>>[] = []

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()))
})

describe('API bootstrap', () => {
  it('exposes a health check', async () => {
    const app = await buildApp()
    apps.push(app)

    const response = await app.inject({ method: 'GET', url: '/health' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'ok' })
  })

  it('keys callers by Fly-Client-IP on Fly and never by a forged X-Forwarded-For', async () => {
    const fly = await buildApp({}, undefined, true)
    const local = await buildApp({}, undefined, false)
    apps.push(fly, local)
    for (const app of [fly, local]) app.get('/ip-probe', async (request) => ({ ip: request.ip }))
    const probe = (app: typeof fly, headers: Record<string, string>) =>
      app
        .inject({ method: 'GET', url: '/ip-probe', remoteAddress: '172.16.0.9', headers })
        .then((response) => response.json().ip)

    expect(await probe(fly, { 'fly-client-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1' })).toBe(
      '203.0.113.7',
    )
    expect(await probe(fly, { 'x-forwarded-for': '1.1.1.1' })).toBe('172.16.0.9')
    expect(
      await probe(local, { 'fly-client-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1' }),
    ).toBe('172.16.0.9')
  })

  it('does not trust a clinic id sent by the client', async () => {
    const app = await buildApp()
    apps.push(app)
    app.get('/tenant-probe', async (request) => ({ tenantContext: request.tenantContext }))

    const response = await app.inject({
      method: 'GET',
      url: '/tenant-probe',
      headers: { 'x-clinic-id': 'clinic-from-client' },
    })

    expect(response.json()).toEqual({ tenantContext: null })
  })

  it('fails closed when a tenant-aware route has no authorized context', async () => {
    const app = await buildApp()
    apps.push(app)
    app.get('/tenant-required', async (request) => {
      const tenant = requireTenantContext(request)
      return { clinicId: tenant.clinicId }
    })

    const response = await app.inject({
      method: 'GET',
      url: '/tenant-required',
      headers: { 'x-clinic-id': 'clinic-from-client' },
    })

    expect(response.statusCode).toBe(401)
  })
})
