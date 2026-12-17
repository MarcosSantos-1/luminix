'use client'

import { Button } from '@heroui/react'
import { useState } from 'react'
import type { ClinicApi } from '../settings/clinic-api'

/** Tells the pages that a Pix was checked, so they reload their own lists. */
export const pixChecked = 'luminix:pix-checked'

/** "Confirmar recebido" and "Não recebi" of one Pix a client says she sent. */
export function PixActions({
  api,
  path,
  onDone,
}: {
  api: ClinicApi
  /** \`gifts/:id/pix\` or \`appointments/:id/deposit\`. */
  path: string
  onDone?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')

  async function act(action: 'confirm' | 'dispute') {
    setBusy(true)
    setError('')
    try {
      await api.post(`${path}/${action}`, {})
      onDone?.()
      window.dispatchEvent(new Event(pixChecked))
    } catch {
      setError('Não foi possível registrar. Tente de novo.')
    } finally {
      setBusy(false)
      setAsking(false)
    }
  }

  return (
    <div className="pix-actions">
      {asking ? (
        <>
          <span>Não achou no extrato? A cliente é avisada.</span>
          <Button size="sm" isDisabled={busy} onPress={() => void act('dispute')}>
            Sim, não recebi
          </Button>
          <Button size="sm" variant="ghost" onPress={() => setAsking(false)}>
            Voltar
          </Button>
        </>
      ) : (
        <>
          <Button size="sm" isDisabled={busy} onPress={() => void act('confirm')}>
            {busy ? 'Registrando…' : 'Confirmar recebido'}
          </Button>
          <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => setAsking(true)}>
            Não recebi
          </Button>
        </>
      )}
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
