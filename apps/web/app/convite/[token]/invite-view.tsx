'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { BellRing, CalendarCheck2, Check, ShieldCheck, UserRound } from 'lucide-react'
import {
  acceptInvite,
  forgetPendingInvite,
  readInvite,
  rememberChosenSpace,
  rememberPendingInvite,
  takePendingSpace,
  useClient,
  type InviteView,
} from '../../../lib/client-app/store'

type State =
  { kind: 'loading' } | { kind: 'missing'; message: string } | { kind: 'ready'; invite: InviteView }

export function InvitePage({ token }: { token: string }) {
  const router = useRouter()
  const { ready, account } = useClient()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [share, setShare] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    void readInvite(token, true).then(({ invite, error: problem }) =>
      setState(invite ? { kind: 'ready', invite } : { kind: 'missing', message: problem ?? '' }),
    )
  }, [token])

  const invite = state.kind === 'ready' ? state.invite : null
  const slug = invite?.clinic.slug ?? null

  function enter(path: 'cadastro' | 'entrar') {
    rememberPendingInvite(token)
    router.push(`/cliente/${path}${slug ? `?espaco=${slug}` : ''}`)
  }

  async function accept() {
    setBusy(true)
    setError('')
    const result = await acceptInvite(token, share)
    setBusy(false)
    if (result.error || !result.slug) return setError(result.error ?? '')
    forgetPendingInvite()
    takePendingSpace()
    rememberChosenSpace(result.slug)
    setDone(true)
  }

  if (state.kind === 'loading')
    return (
      <main className="gift" aria-busy="true">
        <div className="gift-card gift-card-loading" />
      </main>
    )
  if (state.kind === 'missing')
    return (
      <main className="gift">
        <section className="gift-card gift-closed">
          <UserRound size={30} aria-hidden />
          <h1>Convite não encontrado</h1>
          <p>{state.message || 'Peça um novo link ao espaço.'}</p>
        </section>
      </main>
    )

  const view = state.invite
  return (
    <main className="gift" data-theme={view.clinic.theme ?? 'rosa'}>
      <header className="gift-hero">
        {view.clinic.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="gift-logo" src={view.clinic.logoUrl} alt="" width={64} height={64} />
        ) : (
          <span className="gift-logo gift-logo-letter" aria-hidden>
            {view.clinic.name.slice(0, 1)}
          </span>
        )}
        <span className="gift-tag">{done ? 'Tudo pronto' : 'Convite'}</span>
        <h1>
          {done
            ? `Pronto, ${view.firstName}!`
            : `${view.firstName}, ${view.clinic.name} te convidou`}
        </h1>
        <p>
          {done
            ? 'Sua conta já está ligada ao seu cadastro no espaço.'
            : 'Acompanhe seus horários e agende pelo app do espaço.'}
        </p>
      </header>

      <section className="gift-card">
        <div className="gift-package">
          <ul>
            <li>
              <CalendarCheck2 size={16} aria-hidden /> Agende e remarque sem trocar mensagens
            </li>
            <li>
              <BellRing size={16} aria-hidden /> Lembretes e confirmações num lugar só
            </li>
            <li>
              <ShieldCheck size={16} aria-hidden /> Sua ficha protegida: você decide quem vê
            </li>
          </ul>
        </div>

        {done || view.state === 'accepted' ? (
          <div className="gift-claim">
            {!done && <p>Este convite já foi usado. Se foi você, é só entrar na sua conta.</p>}
            <button type="button" className="gift-button" onClick={() => router.push('/cliente')}>
              <Check size={18} aria-hidden /> {done ? 'Abrir o app do espaço' : 'Entrar'}
            </button>
          </div>
        ) : (
          <div className="gift-claim">
            {!ready ? (
              <div className="gift-button gift-button-wait" aria-busy="true" />
            ) : !account ? (
              <>
                <p>Crie sua conta grátis no Luminix. Ela já entra ligada ao seu cadastro.</p>
                <button type="button" className="gift-button" onClick={() => enter('cadastro')}>
                  Criar minha conta
                </button>
                <button type="button" className="gift-link-button" onClick={() => enter('entrar')}>
                  Já tenho conta
                </button>
              </>
            ) : (
              <>
                <label className="gift-share">
                  <input
                    type="checkbox"
                    checked={share}
                    onChange={(event) => setShare(event.target.checked)}
                  />
                  <span>
                    Deixar {view.clinic.name} ver a ficha de saúde da minha conta, para não
                    preencher de novo.
                  </span>
                </label>
                <button type="button" className="gift-button" disabled={busy} onClick={accept}>
                  {busy ? 'Ligando…' : 'Aceitar convite'}
                </button>
                <small className="gift-who">Entrou como {account.email}</small>
              </>
            )}
            {error && (
              <p className="gift-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </section>
      <footer className="gift-footer">Luminix</footer>
    </main>
  )
}
