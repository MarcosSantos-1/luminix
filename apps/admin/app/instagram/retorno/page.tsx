'use client'

import { Spinner } from '@heroui/react'
import { useEffect, useRef, useState } from 'react'
import { ClinicApiError, useClinicApi } from '@/components/manager/settings/clinic-api'

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * Where Instagram sends the person back (ADR-053). It runs inside the signed-in panel, so the API
 * accepts the connection only from whoever started it.
 */
export default function InstagramReturn() {
  const [query, setQuery] = useState<URLSearchParams | null>(null)
  const clinicId = query?.get('state')?.split('.')[0] ?? ''
  const code = query?.get('code') ?? ''
  const valid = uuid.test(clinicId) && Boolean(code)
  const api = useClinicApi(clinicId)
  const [result, setResult] = useState('')
  // The code works only once.
  const sent = useRef(false)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address exists only here
    setQuery(new URLSearchParams(window.location.search))
  }, [])

  useEffect(() => {
    if (!valid || !api.ready || sent.current) return
    sent.current = true
    void api
      .post<{ username: string }>('marketing/ai/instagram/complete', {
        code,
        state: query!.get('state'),
      })
      .then(({ username }) => {
        window.history.replaceState(null, '', '/instagram/retorno')
        setResult(`Pronto! @${username} está conectado.`)
      })
      .catch((error) =>
        setResult(
          error instanceof ClinicApiError &&
            error.message === 'Instagram account is not professional'
            ? 'Essa conta é pessoal. Mude para Comercial ou Criador de conteúdo no Instagram e tente de novo.'
            : 'Não foi possível conectar. Volte ao Marketing e tente de novo.',
        ),
      )
  }, [api, code, query, valid])

  const message =
    result ||
    (query && !valid ? 'A conexão foi cancelada. Volte ao Marketing se quiser tentar de novo.' : '')

  return (
    <main
      style={{
        display: 'grid',
        placeContent: 'center',
        justifyItems: 'center',
        gap: 16,
        minHeight: '100dvh',
        padding: 24,
        textAlign: 'center',
      }}
    >
      {message ? (
        <>
          <p role="status">{message}</p>
          <a href={uuid.test(clinicId) ? `/c/${clinicId}` : '/'}>Voltar ao painel</a>
        </>
      ) : (
        <>
          <Spinner aria-label="Conectando" />
          <p>Conectando o Instagram… Se demorar, confira se você está com o painel aberto.</p>
        </>
      )}
    </main>
  )
}
