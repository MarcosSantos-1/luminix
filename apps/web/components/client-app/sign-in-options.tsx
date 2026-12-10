'use client'

import { Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { changeLoginEmail, connectGoogle, hasGoogle, loginEmail } from '../../lib/client-app/store'

/**
 * How she signs in: connect Google, or move to another e-mail (confirmed by a link sent to the
 * new address; until then the old one keeps working).
 */
export function SignInOptions() {
  const [google, setGoogle] = useState(() => hasGoogle())
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function connect() {
    setBusy(true)
    setMessage('')
    const problem = await connectGoogle()
    setBusy(false)
    if (problem) return setMessage(problem)
    if (hasGoogle()) {
      setGoogle(true)
      setMessage('Conta Google conectada. Agora você também pode entrar por ela.')
    }
  }

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email') ?? '')
    setBusy(true)
    setMessage('')
    const problem = await changeLoginEmail(email)
    setBusy(false)
    if (problem) return setMessage(problem)
    setEditing(false)
    setMessage('Enviamos um link para o novo e-mail. A troca vale depois que você clicar nele.')
  }

  return (
    <section className="ca-signin-options" aria-label="Formas de entrar">
      <h2>Formas de entrar</h2>
      <p className="ca-muted">Hoje: {loginEmail()}</p>
      {editing ? (
        <form className="ca-form" onSubmit={(event) => void change(event)}>
          <label>
            Novo e-mail
            <input name="email" type="email" autoComplete="email" required maxLength={254} />
          </label>
          <button type="submit" className="ca-button" disabled={busy}>
            {busy ? 'Enviando…' : 'Enviar confirmação'}
          </button>
          <button type="button" className="ca-button ghost" onClick={() => setEditing(false)}>
            Cancelar
          </button>
        </form>
      ) : (
        <>
          <button type="button" className="ca-button ghost" onClick={() => setEditing(true)}>
            <Mail size={18} aria-hidden /> Trocar e-mail de acesso
          </button>
          {google ? (
            <p className="ca-muted">Google conectado ✓</p>
          ) : (
            <button
              type="button"
              className="ca-button ghost"
              disabled={busy}
              onClick={() => void connect()}
            >
              Conectar conta Google
            </button>
          )}
        </>
      )}
      {message ? <p role="status">{message}</p> : null}
    </section>
  )
}
