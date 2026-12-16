'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useStaff } from '@/components/staff-provider'
import { sendPasswordResetEmail, sendSignInLinkToEmail } from 'firebase/auth'
import { getFirebaseAuth } from '@/lib/firebase'
import { uploadClinicMedia } from '@/lib/media-upload'

export class ClinicApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string } | null,
  ) {
    super(body?.error ?? 'Request failed')
  }
}

export type ClinicApi = {
  ready: boolean
  get<T>(path: string, query?: Record<string, string>): Promise<T>
  put<T>(path: string, body: unknown): Promise<T>
  post<T>(path: string, body: unknown): Promise<T>
  del<T>(path: string): Promise<T>
  upload(
    kind:
      | 'clinic_logo'
      | 'public_photo'
      | 'professional_photo'
      | 'library_photo'
      | 'client_photo'
      | 'product_photo',
    file: File,
    subjectRef?: string,
  ): Promise<{ id: string; url: string }>
  /** A ready video (MP4, MOV or WebM), sent in pieces; `onProgress` goes from 0 to 1. */
  uploadVideo(file: File, onProgress?: (done: number) => void): Promise<{ id: string; url: string }>
  /**
   * Firebase sends its "set your password" e-mail (template configured in the Firebase console).
   * Used for new staff invitations, resending and password resets.
   */
  sendAccessEmail(email: string): Promise<void>
  /**
   * One-time sign-in link to a member: the Luminix e-mail through the API, or Firebase's own
   * e-mail link when the API has no e-mail provider configured.
   */
  sendAccessLink(memberId: string, email: string): Promise<void>
  postalCode(
    cep: string,
  ): Promise<{ street: string; district: string; city: string; state: string } | null>
}

const Context = createContext<ClinicApi | null>(null)

/** Lets development fixtures replace the network; production always uses the staff session. */
export function ClinicApiProvider({ value, children }: { value: ClinicApi; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useClinicApi(clinicId: string): ClinicApi {
  const override = useContext(Context)
  const { user } = useStaff()
  return useMemo<ClinicApi>(() => {
    if (override) return override
    async function call<T>(
      method: 'GET' | 'PUT' | 'POST' | 'DELETE',
      path: string,
      body?: unknown,
      query?: Record<string, string>,
    ) {
      if (!user) throw new ClinicApiError(401, null)
      const url = new URL(`/api/clinics/${clinicId}/${path}`, window.location.origin)
      for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value)
      const response = await fetch(url, {
        method,
        headers: {
          authorization: `Bearer ${await user.getIdToken()}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(
          path.startsWith('marketing/ai/') ||
            path.startsWith('marketing/videos/') ||
            path === 'onboarding/descriptions-ai'
            ? 70_000
            : 20_000,
        ),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        // Plan in read-only mode (ADR-039): the panel shows the plan instead of a generic error.
        if (response.status === 402 && typeof window !== 'undefined')
          window.dispatchEvent(new CustomEvent('luminix:subscription-required'))
        throw new ClinicApiError(response.status, data)
      }
      return data as T
    }
    return {
      ready: Boolean(user),
      get: (path, query) => call('GET', path, undefined, query),
      put: (path, body) => call('PUT', path, body),
      post: (path, body) => call('POST', path, body),
      del: (path) => call('DELETE', path),
      async sendAccessLink(memberId, email) {
        try {
          await call('POST', `staff/${memberId}/access-link`, {})
        } catch (error) {
          if (!(error instanceof ClinicApiError) || error.status !== 503) throw error
          await sendSignInLinkToEmail(getFirebaseAuth(), email, {
            url: `${window.location.origin}/login?acesso=link&c=${encodeURIComponent(clinicId)}`,
            handleCodeInApp: true,
          })
        }
      },
      async sendAccessEmail(email) {
        await sendPasswordResetEmail(getFirebaseAuth(), email, {
          url: `${window.location.origin}/login`,
        })
      },
      async upload(kind, file, subjectRef) {
        if (!user) throw new ClinicApiError(401, null)
        const { asset } = await uploadClinicMedia({
          clinicId,
          token: await user.getIdToken(),
          kind,
          subjectRef,
          file,
        })
        return { id: asset.id, url: asset.largeUrl }
      },
      async uploadVideo(file, onProgress) {
        if (!user) throw new ClinicApiError(401, null)
        const { id, partSize } = await call<{ id: string; partSize: number }>(
          'POST',
          'marketing/videos',
          { mime: file.type, bytes: file.size },
        )
        const parts = Math.ceil(file.size / partSize)
        for (let part = 0; part < parts; part++) {
          const response = await fetch(
            `/api/clinics/${clinicId}/marketing/videos/${id}/parts/${part}`,
            {
              method: 'PUT',
              headers: {
                authorization: `Bearer ${await user.getIdToken()}`,
                'Content-Type': 'application/octet-stream',
              },
              body: file.slice(part * partSize, (part + 1) * partSize),
              signal: AbortSignal.timeout(90_000),
            },
          )
          if (!response.ok)
            throw new ClinicApiError(response.status, await response.json().catch(() => null))
          onProgress?.((part + 1) / (parts + 1))
        }
        const done = await call<{ id: string; url: string }>(
          'POST',
          `marketing/videos/${id}/finish`,
          {},
        )
        onProgress?.(1)
        return done
      },
      async postalCode(cep) {
        if (!user || !/^[0-9]{8}$/.test(cep)) return null
        const response = await fetch(`/api/address/postal-code/${cep}`, {
          headers: { authorization: `Bearer ${await user.getIdToken()}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) return null
        const data: {
          address?: { street: string; district: string; city: string; state: string }
        } = await response.json()
        return data.address ?? null
      },
    }
  }, [override, user, clinicId])
}

/** Loads one resource; keeps showing the last good value while refreshing. */
export function useClinicResource<T>(api: ClinicApi, path: string) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({
    loading: true,
  })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!api.ready) return
    let active = true
    void api
      .get<T>(path)
      .then((data) => active && setState({ data, loading: false }))
      .catch(
        () =>
          active &&
          setState((current) => ({
            ...current,
            loading: false,
            error: 'Não conseguimos carregar estas informações agora.',
          })),
      )
    return () => {
      active = false
    }
  }, [api, path, retry])
  const reload = useCallback(() => {
    setState((current) => ({ ...current, loading: true, error: undefined }))
    setRetry((value) => value + 1)
  }, [])
  const setData = useCallback((data: T) => setState({ data, loading: false }), [])
  return { ...state, reload, setData }
}
