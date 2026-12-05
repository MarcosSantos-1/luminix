'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import {
  confirmationMethod,
  deleteAccount,
  loadDeletionPreview,
  signOut,
  useClient,
  type DeletionPreview,
} from '../../../lib/client-app/store'
import { formatMoney } from '../../../lib/client-app/format'
import { Splash } from '../../../components/client-app/shell'

const providers = { google: 'Google', apple: 'Apple' }

/** What happens to the money of one booked visit if the account goes away now. */
function moneyNote(item: DeletionPreview['appointments'][number]) {
  if (item.paidCents !== null) {
    const back = item.refundCents ?? item.paidCents
    if (back >= item.paidCents) return `${formatMoney(item.paidCents)} voltam para você.`
    return back > 0
      ? `Voltam ${formatMoney(back)} de ${formatMoney(item.paidCents)}: o prazo de cancelamento passou.`
      : `Sem estorno de ${formatMoney(item.paidCents)}: o prazo de cancelamento passou.`
  }
  if (item.manualDepositCents)
    return `Sinal de ${formatMoney(item.manualDepositCents)} pago direto ao espaço: combine a devolução antes de excluir.`
  return null
}

/** Account deletion (ADR-047): says what happens, asks for proof of identity, then erases. */
export default function DeleteAccountPage() {
  const router = useRouter()
  const { ready, account } = useClient()
  // undefined: loading; null: could not load.
  const [preview, setPreview] = useState<DeletionPreview | null | undefined>(undefined)
  const [password, setPassword] = useState('')
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const signedIn = Boolean(account)
  useEffect(() => {
    if (ready && !signedIn) router.replace('/cliente/entrar')
  }, [ready, signedIn, router])
  const load = useCallback(() => {
    void loadDeletionPreview().then(setPreview)
  }, [])
  useEffect(() => {
    if (signedIn) load()
  }, [signedIn, load])

  if (!ready || !account) return <Splash />
  const method = confirmationMethod()

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const failure = await deleteAccount(password)
    setBusy(false)
    if (failure !== null) return setError(failure)
    setDone(true)
  }

  return (
    <div className="ca ca-flow" data-theme="luminix">
      <div className="ca-flow-card">
        <header className="ca-flow-top">
          {done ? (
            <span className="ca-wordmark">Luminix</span>
          ) : (
            <button
              type="button"
              className="ca-icon-button"
              aria-label="Voltar"
              onClick={() => router.back()}
            >
              <ArrowLeft size={18} aria-hidden />
            </button>
          )}
        </header>

        <div className="ca-window">
          {done ? (
            <>
              <h1>Conta excluída</h1>
              <p className="ca-lead">
                {preview?.staffSpaces.length
                  ? 'Seus dados de cliente foram apagados. Seu acesso de gestão continua.'
                  : 'Seus dados foram apagados.'}
              </p>
              <button
                type="button"
                className="ca-button"
                onClick={() => {
                  signOut()
                  router.replace('/cliente/entrar')
                }}
              >
                Concluir
              </button>
            </>
          ) : (
            <>
              <h1>Excluir conta</h1>
              {preview === undefined && <p className="ca-muted">Conferindo sua conta…</p>}
              {preview === null && (
                <>
                  <p className="ca-lead">Não foi possível carregar. Verifique sua internet.</p>
                  <button type="button" className="ca-button ghost" onClick={load}>
                    Tentar de novo
                  </button>
                </>
              )}
              {preview && (
                <form className="ca-form" onSubmit={remove}>
                  <section className="ca-delete-card">
                    <h2>O que é apagado, para sempre</h2>
                    <ul>
                      <li>Seu cadastro: nome, celular, e-mail e foto.</li>
                      <li>Fichas de saúde, na conta e nos espaços.</li>
                      <li>Seus espaços, avisos e cartões salvos.</li>
                    </ul>
                    <p>
                      Os espaços guardam só o registro de atendimentos e valores, sem seu nome, para
                      as obrigações fiscais deles.
                    </p>
                  </section>

                  {preview.appointments.length > 0 && (
                    <section className="ca-delete-card">
                      <h2>Horários que serão cancelados</h2>
                      <ul>
                        {preview.appointments.map((item) => {
                          const note = moneyNote(item)
                          const when = new Date(item.startsAt)
                          return (
                            <li key={`${item.space}-${item.startsAt}-${item.service}`}>
                              {item.service} · {item.space} · {when.toLocaleDateString('pt-BR')} às{' '}
                              {when.toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                              {note && <strong>{note}</strong>}
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  )}

                  {preview.packages.length > 0 && (
                    <section className="ca-delete-card">
                      <h2>Pacotes com sessões a usar</h2>
                      <ul>
                        {preview.packages.map((item) => (
                          <li key={`${item.space}-${item.name}`}>
                            {item.name} · {item.space}
                          </li>
                        ))}
                      </ul>
                      <p>
                        <strong>
                          O Luminix não estorna pacotes. Fale com o espaço antes de excluir.
                        </strong>
                      </p>
                    </section>
                  )}

                  {preview.staffSpaces.length > 0 && (
                    <p className="ca-note">
                      Você também administra {preview.staffSpaces.join(', ')}. Esse acesso e o seu
                      login continuam: só a parte de cliente é apagada.
                    </p>
                  )}

                  {method === 'password' ? (
                    <label>
                      Sua senha
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                      />
                    </label>
                  ) : (
                    <p className="ca-note">
                      Para confirmar que é você, o {providers[method]} vai pedir seu acesso de novo.
                    </p>
                  )}

                  <label className="ca-delete-check">
                    <input
                      type="checkbox"
                      checked={understood}
                      onChange={(event) => setUnderstood(event.target.checked)}
                    />
                    Entendo que não dá para desfazer.
                  </label>
                  <p className="ca-error" role="alert">
                    {error}
                  </p>
                  <button type="submit" className="ca-button danger" disabled={busy || !understood}>
                    {busy ? 'Excluindo…' : 'Excluir minha conta'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
