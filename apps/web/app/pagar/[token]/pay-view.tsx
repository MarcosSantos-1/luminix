'use client'

import {
  CalendarClock,
  Check,
  Clock3,
  Copy,
  CreditCard,
  QrCode,
  ShieldAlert,
  Sparkles,
  UserRound,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { PixReportedDialog } from '../../../components/client-app/pix-reported-dialog'
import { clinicTheme } from '../../../lib/public-clinic'

type Link = {
  clinic: {
    name: string
    slug: string | null
    theme: string | null
    logoUrl: string | null
    whatsapp: string | null
  }
  open: boolean
  appointment: {
    id: string
    firstName: string
    service: string
    professional: string | null
    startsAt: string
    status: string
  }
  deposit: { cents: number; status: string } | null
  online: { status: string; cents: number | null } | null
  pix: { code: string; key: string; keyType: string; holder: string } | null
}

type State =
  { kind: 'loading' } | { kind: 'missing' } | { kind: 'error' } | { kind: 'ready'; link: Link }

const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'https://luminix-api.fly.dev').replace(
  /\/$/,
  '',
)
const zone = 'America/Sao_Paulo'

const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: zone,
  })
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: zone })
const weekday = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { weekday: 'short', timeZone: zone }).replace('.', '')
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: zone })

const keyLabels: Record<string, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  phone: 'Celular',
  random: 'Chave aleatória',
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((word) => word.length > 2 || /^[A-ZÀ-Ú]/.test(word))
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('') || name.slice(0, 1).toUpperCase()

function whatsappLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, '')
  return digits.length >= 10 ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null
}

export function PayView({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_URL}/client/payment-links/${token}`, {
      signal: controller.signal,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
      .then(async (response) => {
        if (response.status === 404) return setState({ kind: 'missing' })
        if (!response.ok) return setState({ kind: 'error' })
        setState({ kind: 'ready', link: (await response.json()) as Link })
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== 'AbortError') setState({ kind: 'error' })
      })
    return () => controller.abort()
  }, [token])

  const clinic = state.kind === 'ready' ? state.link.clinic : null

  return (
    <main className="confirm" data-theme={clinicTheme(clinic?.theme ?? 'rosa')}>
      <header className="confirm-hero">
        {clinic ? (
          <>
            <span className="confirm-logo" aria-hidden={!clinic.logoUrl}>
              {clinic.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- remote media, any size
                <img src={clinic.logoUrl} alt={`Logo de ${clinic.name}`} />
              ) : (
                initials(clinic.name)
              )}
            </span>
            <p className="confirm-space">{clinic.name}</p>
          </>
        ) : (
          <span className="confirm-logo is-placeholder" aria-hidden />
        )}
      </header>

      <div className="confirm-card">
        {state.kind === 'loading' ? (
          <div className="confirm-skeleton" role="status" aria-label="Carregando o pagamento">
            <i />
            <i />
            <i />
          </div>
        ) : state.kind === 'missing' ? (
          <Message
            icon={<CalendarClock size={26} aria-hidden />}
            title="Este link não vale mais"
            text="O espaço mandou um link novo ou o horário mudou. Use o link da mensagem mais recente ou fale direto com o espaço."
          />
        ) : state.kind === 'error' ? (
          <Message
            icon={<ShieldAlert size={26} aria-hidden />}
            title="Não conseguimos abrir agora"
            text="Verifique sua internet e tente de novo em alguns instantes."
          />
        ) : (
          <Ready
            token={token}
            link={state.link}
            onChange={(link) => setState({ kind: 'ready', link })}
          />
        )}
      </div>
      <p className="confirm-footer">
        <Sparkles size={13} aria-hidden /> Enviado pelo Luminix em nome do espaço
      </p>
    </main>
  )
}

function Message({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <section className="confirm-message">
      <span className="confirm-message-icon">{icon}</span>
      <h1>{title}</h1>
      <p>{text}</p>
    </section>
  )
}

function Ready({
  token,
  link,
  onChange,
}: {
  token: string
  link: Link
  onChange: (link: Link) => void
}) {
  const [busy, setBusy] = useState<'paid' | 'checkout' | null>(null)
  const [copied, setCopied] = useState(false)
  const [failure, setFailure] = useState('')
  const [informed, setInformed] = useState(false)
  const visit = link.appointment
  const deposit = link.deposit
  const online = link.online
  const when = `${dayLabel(visit.startsAt)}, ${clock(visit.startsAt)}`
  const talk = link.clinic.whatsapp
    ? whatsappLink(
        link.clinic.whatsapp,
        `Olá! Sou ${visit.firstName}. Sobre o sinal do meu horário de ${visit.service} (${when}).`,
      )
    : null

  const paid =
    deposit?.status === 'confirmed' || online?.status === 'paid'
      ? 'confirmed'
      : deposit?.status === 'reported'
        ? 'reported'
        : null

  async function post(path: 'paid' | 'checkout') {
    setBusy(path)
    setFailure('')
    try {
      const response = await fetch(`${API_URL}/client/payment-links/${token}/${path}`, {
        method: 'POST',
        referrerPolicy: 'no-referrer',
      })
      if (response.status === 409) {
        setFailure(
          path === 'checkout'
            ? 'Este pagamento já foi encerrado. Fale com o espaço para receber um novo link.'
            : 'Este sinal já foi informado ou o horário foi encerrado.',
        )
        return null
      }
      if (!response.ok) throw new Error('failed')
      return (await response.json()) as { url?: string }
    } catch {
      setFailure('Não foi possível agora. Tente de novo em instantes.')
      return null
    } finally {
      setBusy(null)
    }
  }

  async function reportPaid() {
    const done = await post('paid')
    if (done && deposit) {
      onChange({ ...link, pix: null, deposit: { ...deposit, status: 'reported' } })
      setInformed(true)
    }
  }

  async function openCheckout() {
    const done = await post('checkout')
    if (done?.url) window.location.assign(done.url)
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setFailure('Não foi possível copiar. Toque e segure o código para copiar.')
    }
  }

  const amount = deposit?.cents ?? online?.cents ?? null

  return (
    <>
      <p
        className={`confirm-status is-${paid === 'confirmed' ? 'ok' : link.open ? 'wait' : 'bad'}`}
        role="status"
      >
        {paid === 'confirmed' ? (
          <>
            <Check size={15} aria-hidden /> Sinal confirmado
          </>
        ) : paid === 'reported' ? (
          <>
            <Clock3 size={15} aria-hidden /> Pagamento em conferência
          </>
        ) : link.open ? (
          <>
            <Clock3 size={15} aria-hidden /> Falta o sinal
          </>
        ) : (
          <>
            <CalendarClock size={15} aria-hidden /> Horário encerrado
          </>
        )}
      </p>
      <h1 className="confirm-title">
        {paid === 'confirmed'
          ? `Tudo certo, ${visit.firstName}! Seu horário está garantido.`
          : paid === 'reported'
            ? `Obrigado, ${visit.firstName}! O espaço vai conferir.`
            : link.open
              ? `${visit.firstName}, falta só o sinal para garantir seu horário`
              : 'Este horário não está mais aberto para pagamento'}
      </h1>

      <div className="confirm-ticket">
        <div className="confirm-date" aria-hidden>
          <small>{weekday(visit.startsAt)}</small>
          <strong>{shortDay(visit.startsAt)}</strong>
          <span>{clock(visit.startsAt)}</span>
        </div>
        <dl className="confirm-visit">
          <div>
            <dt>
              <Sparkles size={14} aria-hidden /> Serviço
            </dt>
            <dd>{visit.service}</dd>
          </div>
          <div>
            <dt>
              <Clock3 size={14} aria-hidden /> Quando
            </dt>
            <dd>{when}</dd>
          </div>
          {visit.professional ? (
            <div>
              <dt>
                <UserRound size={14} aria-hidden /> Com
              </dt>
              <dd>{visit.professional}</dd>
            </div>
          ) : null}
          {amount ? (
            <div>
              <dt>
                <QrCode size={14} aria-hidden /> Sinal
              </dt>
              <dd>{money(amount)}</dd>
            </div>
          ) : null}
        </dl>
      </div>

      {link.open && link.pix && deposit?.status === 'awaiting' ? (
        <section className="pay-pix" aria-label="Pagar com Pix">
          <p className="pay-pix-title">
            <QrCode size={18} aria-hidden /> Pix de {money(deposit.cents)}
          </p>
          <p className="pay-pix-hint">
            Copie o código, abra o app do seu banco e escolha <strong>Pix copia e cola</strong>.
          </p>
          <code className="pay-pix-code">{link.pix.code}</code>
          <button
            type="button"
            className="confirm-primary"
            onClick={() => void copy(link.pix!.code)}
          >
            {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
            {copied ? 'Código copiado' : 'Copiar código Pix'}
          </button>
          <p className="pay-pix-key">
            {keyLabels[link.pix.keyType] ?? 'Chave'}: {link.pix.key} · {link.pix.holder}
          </p>
          <button
            type="button"
            className="confirm-secondary"
            disabled={busy !== null}
            onClick={() => void reportPaid()}
          >
            <Check size={18} aria-hidden /> {busy === 'paid' ? 'Enviando…' : 'Já paguei'}
          </button>
        </section>
      ) : null}

      {link.open && online?.status === 'awaiting' ? (
        <div className="confirm-actions">
          <button
            type="button"
            className="confirm-primary"
            disabled={busy !== null}
            onClick={() => void openCheckout()}
          >
            <CreditCard size={18} aria-hidden />
            {busy === 'checkout' ? 'Abrindo…' : 'Pagar com Pix ou cartão'}
          </button>
        </div>
      ) : null}

      <PixReportedDialog
        open={informed}
        kind="deposit"
        onDone={() =>
          window.location.assign(
            link.clinic.slug
              ? `/cliente?espaco=${encodeURIComponent(link.clinic.slug)}`
              : '/cliente',
          )
        }
      />
      {paid === 'reported' ? (
        <p className="confirm-note">
          Avisamos o espaço que você pagou. Assim que conferir no banco, o horário fica confirmado.
        </p>
      ) : null}
      {link.open && deposit?.status === 'awaiting' && !link.pix ? (
        <p className="confirm-note">
          O espaço ainda não cadastrou a chave Pix. Fale com a equipe para combinar o pagamento.
        </p>
      ) : null}

      {failure ? (
        <p className="confirm-error" role="alert">
          {failure}
        </p>
      ) : null}

      {talk ? (
        <a className="confirm-whatsapp" href={talk} target="_blank" rel="noopener noreferrer">
          Falar com o espaço no WhatsApp
        </a>
      ) : null}
    </>
  )
}
