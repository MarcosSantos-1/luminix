'use client'

import './identity-choice.css'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  keepThisAccount,
  signOut,
  unlinkOtherAccount,
  useOtherIdentity,
} from '../../lib/client-app/store'

const masked = (email: string) => {
  const [name, domain] = email.split('@')
  return `${name.slice(0, 2)}•••@${domain}`
}

/**
 * Google/Apple opened an account registered under another e-mail (a Luminix login also linked to
 * someone's management access, for example). Nothing of it is shown until she says whose it is.
 */
export function IdentityChoice() {
  const other = useOtherIdentity()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!other || typeof document === 'undefined') return null
  const method = other.provider === 'apple.com' ? 'Apple ID' : 'conta Google'
  const article = other.provider === 'apple.com' ? 'Este' : 'Esta'

  async function unlink() {
    setBusy(true)
    setError('')
    const failure = await unlinkOtherAccount()
    setBusy(false)
    if (failure) setError(failure)
  }

  return createPortal(
    <div className="idc" onClick={(event) => event.stopPropagation()}>
      <div className="idc-card" role="alertdialog" aria-modal="true" aria-labelledby="idc-title">
        <span className="idc-icon" aria-hidden>
          👤
        </span>
        <h2 id="idc-title">Essa conta é sua?</h2>
        <p>
          {article} {method} (<strong>{other.providerEmail}</strong>) abre o cadastro de{' '}
          <strong>{masked(other.accountEmail)}</strong>.
        </p>
        <button
          type="button"
          className="idc-primary"
          disabled={busy}
          onClick={() => void keepThisAccount()}
        >
          Sim, continuar com essa conta
        </button>
        {other.canUnlink && (
          <>
            <button
              type="button"
              className="idc-secondary"
              disabled={busy}
              onClick={() => void unlink()}
            >
              {busy ? 'Desvinculando…' : 'Não, quero criar a minha'}
            </button>
            <small>
              {article} {method} deixa de entrar naquela conta, inclusive no painel de gestão.
              Depois é só tocar em entrar de novo para fazer o seu cadastro.
            </small>
          </>
        )}
        {error && (
          <p className="idc-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="idc-link" disabled={busy} onClick={signOut}>
          Entrar de outro jeito
        </button>
      </div>
    </div>,
    document.body,
  )
}
