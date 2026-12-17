'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { recordState } from '@luminix/contracts/anamnesis'
import { hasAnyRecord } from '../../../lib/client-app/record'
import { CalendarCheck2, Check, ClipboardList, Clock, Gift, Hourglass } from 'lucide-react'
import {
  claimGift,
  forgetPendingGift,
  readGift,
  rememberChosenSpace,
  peekPendingGift,
  rememberPendingGift,
  takePendingSpace,
  useClient,
} from '../../../lib/client-app/store'
import type { GiftView } from '../../../lib/client-app/types'

type State =
  { kind: 'loading' } | { kind: 'missing'; message: string } | { kind: 'ready'; gift: GiftView }

const dateLabel = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })

function Contents({ gift }: { gift: GiftView }) {
  const pack = gift.package
  return (
    <div className="gift-package">
      <small>
        {pack.kind === 'service'
          ? 'Tratamento'
          : pack.kind === 'combo'
            ? 'Combo de tratamentos'
            : 'Pacote de sessões'}
      </small>
      <strong>{pack.name}</strong>
      <ul>
        {pack.kind === 'service' && (
          <li>
            <Check size={16} aria-hidden />1 atendimento, já pago
          </li>
        )}
        {pack.kind !== 'service' &&
          pack.items.map((item) => (
            <li key={item.name}>
              <Check size={16} aria-hidden />
              {pack.kind === 'combo'
                ? item.name
                : `${item.sessions} ${item.sessions === 1 ? 'sessão' : 'sessões'} de ${item.name}`}
            </li>
          ))}
        {pack.kind === 'combo' && (
          <li>
            <CalendarCheck2 size={16} aria-hidden />
            {pack.sessions} {pack.sessions === 1 ? 'visita' : 'visitas'} com tudo junto
          </li>
        )}
      </ul>
      {pack.validityDays ? (
        <p>
          Depois de resgatar, você tem{' '}
          {pack.validityMonths ? `${pack.validityMonths} meses` : `${pack.validityDays} dias`} para
          usar.
        </p>
      ) : null}
    </div>
  )
}

export function GiftPage({ token }: { token: string }) {
  const router = useRouter()
  const { ready, account } = useClient()
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [share, setShare] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Taken just now: the page says so before anything else happens.
  const [claimedNow, setClaimedNow] = useState<number | null>(null)
  const [needsSex, setNeedsSex] = useState(false)

  useEffect(() => {
    void readGift(token, true).then(({ gift, error: problem }) => {
      // A gift that can no longer be taken is not waited for after sign-in.
      if ((!gift || gift.state !== 'ready') && peekPendingGift() === token) forgetPendingGift()
      setState(gift ? { kind: 'ready', gift } : { kind: 'missing', message: problem ?? '' })
    })
  }, [token])

  const gift = state.kind === 'ready' ? state.gift : null
  const slug = gift?.clinic.slug ?? null
  const linked = Boolean(slug && account?.spaces[slug])

  function signUp(path: 'cadastro' | 'entrar') {
    rememberPendingGift(token)
    router.push(`/cliente/${path}${slug ? `?espaco=${slug}` : ''}`)
  }

  async function claim(shareRecord = share) {
    setBusy(true)
    setError('')
    const result = await claimGift(token, shareRecord)
    setBusy(false)
    // One try per return: a failure stays on screen, and sign-ins later do not come back here.
    forgetPendingGift()
    setNeedsSex(result.needsSex)
    if (result.error || !result.slug) return setError(result.error ?? '')
    // The space came with the link: no need to pick it in the list.
    takePendingSpace()
    rememberChosenSpace(result.slug)
    setClaimedNow(Date.now())
  }

  // Back from creating the account (the gift was waiting on this device): take it at once. A
  // brand-new account has no health record yet, so "share" only means the record she fills next
  // serves this space. An account that already has a record still chooses on the screen.
  const autoTried = useRef(false)
  const freshAccount = Boolean(account && !hasAnyRecord(account))
  useEffect(() => {
    if (autoTried.current || !ready || !account || !gift || gift.state !== 'ready') return
    if (peekPendingGift() !== token || !freshAccount) return
    autoTried.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one claim, started by the return
    void claim(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- claim reads the latest state itself
  }, [ready, account, gift, token, freshAccount])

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
          <Gift size={30} aria-hidden />
          <h1>Presente não encontrado</h1>
          <p>{state.message || 'Confira o link com quem enviou.'}</p>
        </section>
      </main>
    )

  const { gift: view } = state
  const first = view.recipientName.split(' ')[0]

  if (claimedNow !== null) {
    const linkedSpace = slug ? (account?.spaces[slug] ?? null) : null
    const record = linkedSpace
      ? linkedSpace.shareAnamnesis
        ? account?.anamnesis
        : linkedSpace.anamnesis
      : account?.anamnesis
    const needsRecord =
      !record ||
      (linkedSpace
        ? recordState(record, linkedSpace.requiredLevel, linkedSpace.rules) !== 'ok'
        : false)
    const days = view.package.validityDays
    const until = days
      ? new Date(claimedNow + days * 86_400_000).toLocaleDateString('pt-BR', {
          day: 'numeric',
          month: 'long',
          timeZone: 'America/Sao_Paulo',
        })
      : null
    return (
      <main className="gift" data-theme={view.clinic.theme ?? 'rosa'}>
        <header className="gift-hero">
          <span className="gift-tag">
            <Check size={15} aria-hidden /> Presente resgatado
          </span>
          <h1>Pronto, {first}! O presente é seu.</h1>
          <p>
            Já está na sua conta do Luminix, em <b>{view.clinic.name}</b>.
          </p>
        </header>
        <section className="gift-card">
          <Contents gift={view} />
          <p className="gift-validity">
            <Clock size={16} aria-hidden />
            {until
              ? `Use até ${until} (${view.package.validityMonths ? `${view.package.validityMonths} meses` : `${days} dias`}).`
              : 'Sem prazo para usar.'}
          </p>
          <div className="gift-claim">
            {needsRecord ? (
              <>
                <p>
                  Falta só uma coisa: a sua ficha para {view.clinic.name}. Ela é pedida antes do
                  primeiro atendimento e leva poucos minutos.
                </p>
                <button
                  type="button"
                  className="gift-button"
                  onClick={() => router.push(`/cliente/anamnese?espaco=${slug ?? ''}&entrar=1`)}
                >
                  <ClipboardList size={18} aria-hidden /> Preencher minha ficha
                </button>
                <small className="gift-who">
                  Depois é só agendar. O presente fica guardado no início do app até você usar.
                </small>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="gift-button"
                  onClick={() => router.push('/cliente/servicos?meus-pacotes=1')}
                >
                  <CalendarCheck2 size={18} aria-hidden /> Agendar agora
                </button>
                <button
                  type="button"
                  className="gift-link-button"
                  onClick={() => router.push('/cliente')}
                >
                  Deixar para depois
                </button>
                <small className="gift-who">
                  O presente fica guardado no início do app e em Serviços → Seus pacotes
                  {until ? `, até ${until}` : ''}.
                </small>
              </>
            )}
          </div>
        </section>
        <footer className="gift-footer">Luminix</footer>
      </main>
    )
  }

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
        <span className="gift-tag">
          <Gift size={15} aria-hidden /> Presente
        </span>
        <h1>
          {view.state === 'ready'
            ? `${first}, você ganhou um presente`
            : 'Presente de ' + view.buyerName}
        </h1>
        <p>
          de <b>{view.buyerName}</b> · {view.clinic.name}
        </p>
      </header>

      <section className="gift-card">
        {view.message && <blockquote className="gift-message">“{view.message}”</blockquote>}
        <Contents gift={view} />

        {view.state === 'claimed' && (
          <div className="gift-closed">
            <Check size={26} aria-hidden />
            <h2>Este presente já foi resgatado</h2>
            <p>Se foi você, ele já está na sua conta do Luminix.</p>
            <Link className="gift-button" href="/cliente">
              Abrir minha conta
            </Link>
          </div>
        )}

        {view.state === 'expired' && (
          <div className="gift-closed">
            <Hourglass size={26} aria-hidden />
            <h2>O prazo para resgatar acabou</h2>
            <p>Peça a {view.buyerName} um link novo.</p>
          </div>
        )}

        {view.state === 'ready' && (
          <div className="gift-claim">
            {view.audience === 'women' || view.audience === 'men' ? (
              <p className="gift-until">
                Tratamento feito só em {view.audience === 'women' ? 'mulheres' : 'homens'}.
              </p>
            ) : null}
            {view.claimUntil && (
              <p className="gift-until">Resgate até {dateLabel(view.claimUntil)}.</p>
            )}
            {!ready ? (
              <div className="gift-button gift-button-wait" aria-busy="true" />
            ) : !account ? (
              <>
                <p>
                  Para usar, crie sua conta grátis no Luminix. É rápido e o pacote já entra nela.
                </p>
                <button type="button" className="gift-button" onClick={() => signUp('cadastro')}>
                  <Gift size={18} aria-hidden /> Criar conta e resgatar
                </button>
                <button type="button" className="gift-link-button" onClick={() => signUp('entrar')}>
                  Já tenho conta
                </button>
              </>
            ) : (
              <>
                {!linked && (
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
                )}
                <button
                  type="button"
                  className="gift-button"
                  disabled={busy}
                  onClick={() => void claim()}
                >
                  <Gift size={18} aria-hidden /> {busy ? 'Resgatando…' : 'Resgatar presente'}
                </button>
                <small className="gift-who">Entrou como {account.email}</small>
              </>
            )}
            {error && (
              <p className="gift-error" role="alert">
                {error}
              </p>
            )}
            {needsSex && (
              <button
                type="button"
                className="gift-button"
                onClick={() =>
                  router.push(
                    `/cliente/anamnese?voltar=${encodeURIComponent(`/presente/${token}`)}`,
                  )
                }
              >
                <ClipboardList size={18} aria-hidden /> Preencher minha ficha
              </button>
            )}
          </div>
        )}
      </section>
      <footer className="gift-footer">Luminix</footer>
    </main>
  )
}
