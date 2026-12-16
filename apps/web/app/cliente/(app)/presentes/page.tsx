'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  CalendarClock,
  Check,
  Copy,
  CreditCard,
  Eye,
  Gift,
  Hourglass,
  Link2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Share2,
  UserRound,
} from 'lucide-react'
import {
  buyGift,
  keepGift,
  loadGifts,
  loadPackages,
  renewGiftLink,
  reportGiftPix,
  resumeGiftPayment,
  useClient,
} from '../../../../lib/client-app/store'
import { effectivePrice, formatMoney } from '../../../../lib/client-app/format'
import { voucherHref, voucherTitle, voucherUntil } from '../../../../lib/client-app/voucher'
import { bookableServices } from '../../../../lib/public-clinic'
import { useClinic } from '../../../../components/client-app/use-clinic'
import type { Gift as GiftItem, SpacePackages } from '../../../../lib/client-app/types'
import { Empty, PageHeader, Sheet } from '../../../../components/client-app/ui'
import { toast } from '../../../../components/client-app/toast'

// Presente (ADR-049): buy a package for someone and send the link yourself.

const statusLabel: Record<GiftItem['status'], string> = {
  awaiting: 'Aguardando pagamento',
  ready: 'Pronto para enviar',
  claimed: 'Resgatado',
  kept: 'Ficou com você',
  unclaimed: 'Ninguém resgatou',
  expired: 'Pagamento não concluído',
}

const shortDate = (value: string) =>
  new Date(value.length === 10 ? `${value}T12:00:00Z` : value).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'short',
    timeZone: value.length === 10 ? 'UTC' : 'America/Sao_Paulo',
  })

function shareText(gift: GiftItem, spaceName: string) {
  const name = gift.recipientName.split(' ')[0]
  return `${name}, tenho um presente para você: ${gift.packageName} no ${spaceName}. Abra o link para ver e resgatar: ${gift.url}`
}

/** How the person who got it is using the gift (claimed or kept). */
function usageText(gift: {
  status: string
  recipientName: string
  usage?: {
    sessionsTotal: number
    sessionsBooked: number
    sessionsDone: number
    nextVisit: string | null
    expiresOn: string | null
  } | null
}) {
  const usage = gift.usage
  if (!usage) return null
  const who = gift.status === 'kept' ? 'Você' : gift.recipientName.split(' ')[0]
  const total = `${usage.sessionsTotal} ${usage.sessionsTotal === 1 ? 'sessão' : 'sessões'}`
  const parts: string[] = []
  if (usage.nextVisit) {
    const when = new Date(usage.nextVisit).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    })
    parts.push(`${who} agendou para ${when.replace(',', ' às')}`)
  }
  if (usage.sessionsDone > 0) parts.push(`usou ${usage.sessionsDone} de ${total}`)
  else if (!usage.nextVisit) parts.push(`${who} ainda não agendou`)
  if (usage.expiresOn && usage.sessionsDone < usage.sessionsTotal)
    parts.push(
      `vale até ${new Date(`${usage.expiresOn}T12:00:00Z`).toLocaleDateString('pt-BR', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })}`,
    )
  const text = parts.join(' · ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export default function GiftsPage() {
  const { space } = useClient()
  const slug = space?.summary.slug ?? null
  const spaceName = space?.summary.name ?? ''
  const [gifts, setGifts] = useState<GiftItem[] | null>(null)
  const [catalog, setCatalog] = useState<SpacePackages | null>(null)
  const { clinic } = useClinic(slug)
  const [chosen, setChosen] = useState<{ kind: 'package' | 'service'; id: string } | null>(null)
  const [returned, setReturned] = useState(false)
  const [method, setMethod] = useState<'pix' | 'card'>('pix')
  const [busy, setBusy] = useState(false)
  const [keeping, setKeeping] = useState<GiftItem | null>(null)

  const refresh = useCallback(async () => {
    if (!slug) return
    const list = await loadGifts(slug)
    if (list) setGifts(list)
  }, [slug])

  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    const service = search.get('servico')
    const pack = search.get('pacote')
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL after hydration
    setChosen(
      service ? { kind: 'service', id: service } : pack ? { kind: 'package', id: pack } : null,
    )
    setReturned(search.get('pagamento') === 'ok')
  }, [])

  useEffect(() => {
    if (!slug) return
    let active = true
    void loadGifts(slug).then((list) => {
      if (active && list) setGifts(list)
    })
    void loadPackages(slug).then((data) => {
      if (active) setCatalog(data)
    })
    return () => {
      active = false
    }
  }, [slug])

  // Back from Stripe: the link shows up as soon as the payment is confirmed (a few seconds).
  const waiting = gifts?.some((item) => item.status === 'awaiting') ?? false
  useEffect(() => {
    if (!returned || !waiting) return
    const timer = window.setInterval(() => void refresh(), 4000)
    const stop = window.setTimeout(() => window.clearInterval(timer), 120_000)
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(stop)
    }
  }, [returned, waiting, refresh])

  // Back from Stripe: the newest gift (the list comes newest first), once it is paid.
  const justPaid = gifts?.[0]?.status === 'ready' ? gifts[0] : null

  // What can be given: the packages and the fixed-price treatments (paid in the app).
  type Option = {
    kind: 'package' | 'service'
    id: string
    name: string
    detail: string
    priceCents: number
    /** Only women or only men can use it. */
    audience?: 'women' | 'men' | null
  }
  // Without payments in the app, the gift can go straight to the space's Pix.
  const directPix = Boolean(catalog && !catalog.payment.app && catalog.payment.giftPix)
  const offer: Option[] =
    catalog && ((catalog.payment.app && catalog.payment.gifts !== false) || directPix)
      ? [
          ...catalog.packages.map((item) => ({
            kind: 'package' as const,
            id: item.id,
            name: item.name,
            detail: item.items.map((part) => `${part.sessions}× ${part.name}`).join(' · '),
            priceCents: item.priceCents,
            audience: item.audience === 'women' || item.audience === 'men' ? item.audience : null,
          })),
          ...bookableServices(clinic?.services ?? [])
            .filter((item) => item.priceType === 'fixed' && effectivePrice(item) >= 50)
            .map((item) => ({
              kind: 'service' as const,
              id: item.id,
              name: item.name,
              detail: '1 atendimento',
              priceCents: effectivePrice(item),
              audience: item.audience ?? null,
            })),
        ]
      : []
  const pack = offer.find((item) => item.kind === chosen?.kind && item.id === chosen?.id) ?? null
  const offeredPackages = offer.filter((item) => item.kind === 'package')
  const offeredServices = offer.filter((item) => item.kind === 'service')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!slug || !pack) return
    const data = new FormData(event.currentTarget)
    const recipientName = String(data.get('name') ?? '').trim()
    if (!recipientName) return toast.error('Falta o nome', 'Escreva o nome de quem vai ganhar.')
    setBusy(true)
    const result = await buyGift(slug, {
      item: { kind: pack.kind, id: pack.id },
      recipientName,
      message: String(data.get('message') ?? ''),
      method: directPix ? 'pix_direct' : method,
    })
    if (result.error || (!directPix && !result.url)) {
      setBusy(false)
      return toast.error('Não foi possível continuar', result.error ?? '')
    }
    if (result.url) return window.location.assign(result.url)
    setBusy(false)
    setChosen(null)
    await refresh()
    toast.success('Agora é só pagar o Pix', 'O código está em “Seus presentes”.')
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      toast.success('Código Pix copiado')
    } catch {
      toast.error('Não foi possível copiar', code)
    }
  }

  async function report(gift: GiftItem) {
    if (!slug) return
    const problem = await reportGiftPix(slug, gift.id)
    if (problem) toast.error('Não foi possível avisar', problem)
    else toast.success('Espaço avisado', 'O link aparece assim que o pagamento for conferido.')
    await refresh()
  }

  // Waiting for the space to check the bank: the link shows up without reloading.
  const checking = gifts?.some((item) => item.directPix?.reported) ?? false
  useEffect(() => {
    if (!checking) return
    const timer = window.setInterval(() => void refresh(), 15000)
    return () => window.clearInterval(timer)
  }, [checking, refresh])

  async function copy(gift: GiftItem) {
    if (!gift.url) return
    try {
      await navigator.clipboard.writeText(gift.url)
      toast.success('Link copiado')
    } catch {
      toast.error('Não foi possível copiar', gift.url)
    }
  }

  async function shareOther(gift: GiftItem) {
    if (!gift.url) return
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Um presente para você', text: shareText(gift, spaceName) })
      } catch {
        // Closed by the person.
      }
    } else void copy(gift)
  }

  async function renew(gift: GiftItem) {
    if (!slug) return
    const result = await renewGiftLink(slug, gift.id)
    if (result.error) return toast.error('Não foi possível gerar', result.error)
    toast.success('Link novo pronto', 'O link anterior deixou de funcionar.')
    await refresh()
  }

  async function resume(gift: GiftItem) {
    if (!slug) return
    const result = await resumeGiftPayment(slug, gift.id)
    if (result.url) window.location.assign(result.url)
    else {
      toast.error('Pagamento encerrado', result.error ?? '')
      await refresh()
    }
  }

  async function keep() {
    if (!slug || !keeping) return
    const problem = await keepGift(slug, keeping.id)
    setKeeping(null)
    if (problem) return toast.error('Não foi possível', problem)
    toast.success('O pacote agora é seu', 'Agende as sessões em Serviços.')
    await refresh()
  }

  if (!space) return null

  return (
    <div className="ca-page ca-gifts">
      <PageHeader kicker={spaceName} title="Presentes" />

      {returned && !waiting && justPaid && (
        <p className="ca-gift-paid" role="status">
          <Check size={18} aria-hidden />
          <span>
            Pagamento confirmado! Agora envie o link para {justPaid.recipientName.split(' ')[0]}.
          </span>
        </p>
      )}
      {returned && waiting && (
        <p className="ca-flag-note is-strong" role="status">
          <Hourglass size={16} aria-hidden />
          <span>Confirmando o pagamento. O link para enviar aparece aqui em instantes.</span>
        </p>
      )}

      {catalog &&
        !(catalog.payment.app && catalog.payment.gifts !== false) &&
        !catalog.payment.giftPix && (
          <Empty title="Presentes indisponíveis">
            <p>Este espaço ainda não recebe pacotes pelo app. Fale com o espaço para presentear.</p>
          </Empty>
        )}

      {!pack && space.vouchers.length > 0 && (
        <section className="ca-section" aria-label="Seus vouchers">
          <header>
            <h2>Seus vouchers</h2>
            <small>Toque para agendar com o desconto</small>
          </header>
          <ul className="ca-gift-choices">
            {space.vouchers.map((voucher) => (
              <li key={voucher.id}>
                <Link href={voucherHref(voucher)}>
                  <span className="ca-section-icon" aria-hidden>
                    <Gift size={18} />
                  </span>
                  <span>
                    <strong>
                      {voucherTitle(
                        voucher,
                        clinic?.services.find((item) => item.id === voucher.serviceId)?.name,
                      )}
                    </strong>
                    <small>Válido até {voucherUntil(voucher)}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {pack ? (
        <form className="ca-form ca-gift-form" onSubmit={submit}>
          <div className="ca-gift-pack">
            <span className="ca-section-icon" aria-hidden>
              <Gift size={18} />
            </span>
            <span>
              <small>Você vai presentear</small>
              <strong>{pack.name}</strong>
              <em>
                {pack.detail} · {formatMoney(pack.priceCents)}
              </em>
            </span>
            <button type="button" className="ca-link" onClick={() => setChosen(null)}>
              Trocar
            </button>
          </div>
          <label>
            Para quem é
            <input name="name" maxLength={60} placeholder="Nome de quem vai ganhar" required />
          </label>
          <label>
            Mensagem <small>(opcional)</small>
            <textarea
              name="message"
              maxLength={280}
              rows={3}
              placeholder="Ex.: Feliz aniversário! Você merece esse cuidado."
            />
          </label>
          {!directPix && (
            <fieldset>
              <legend>Como pagar</legend>
              <div className="ca-methods" role="radiogroup" aria-label="Forma de pagamento">
                {(
                  [
                    { value: 'pix', label: 'Pix', hint: 'Na hora', icon: QrCode },
                    { value: 'card', label: 'Cartão', hint: 'À vista', icon: CreditCard },
                  ] as const
                ).map(({ value, label, hint, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={method === value}
                    onClick={() => setMethod(value)}
                  >
                    <i className="ca-radio" aria-hidden />
                    <Icon size={20} aria-hidden />
                    <span>
                      <strong>{label}</strong>
                      <small>{hint}</small>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <p className="ca-gift-how">
            {directPix
              ? 'Você paga por Pix direto para o espaço. Depois que ele confirmar o recebimento, o link para enviar aparece aqui. '
              : 'Depois do pagamento, você envia o link pelo WhatsApp. '}
            Quem ganhar cria a conta no Luminix e recebe o presente já pago. Se ninguém resgatar,
            ele fica com você.
          </p>
          {pack.audience && (
            <label className="ca-check">
              <input type="checkbox" required />
              <span>
                Este tratamento é feito só em{' '}
                <strong>{pack.audience === 'women' ? 'mulheres' : 'homens'}</strong>. Confirmo que
                quem vai ganhar pode fazê-lo.
              </span>
            </label>
          )}
          <button type="submit" className="ca-button" disabled={busy}>
            <Gift size={18} aria-hidden />
            {busy
              ? 'Aguarde…'
              : directPix
                ? `Gerar Pix de ${formatMoney(pack.priceCents)}`
                : `Pagar ${formatMoney(pack.priceCents)} e gerar o link`}
          </button>
        </form>
      ) : (
        offer.length > 0 && (
          <>
            {[
              { title: 'Pacotes', list: offeredPackages },
              { title: 'Tratamentos', list: offeredServices },
            ]
              .filter((group) => group.list.length > 0)
              .map((group, index) => (
                <section key={group.title} className="ca-section" aria-label={group.title}>
                  <header>
                    <h2>{index === 0 ? `Escolha o presente · ${group.title}` : group.title}</h2>
                    {index === 0 && <small>Quem ganhar agenda direto pelo app</small>}
                  </header>
                  <ul className="ca-gift-choices">
                    {group.list.map((item) => (
                      <li key={`${item.kind}-${item.id}`}>
                        <button
                          type="button"
                          onClick={() => setChosen({ kind: item.kind, id: item.id })}
                        >
                          <span className="ca-section-icon" aria-hidden>
                            <Gift size={18} />
                          </span>
                          <span>
                            <strong>{item.name}</strong>
                            <small>
                              {item.detail} · {formatMoney(item.priceCents)}
                            </small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </>
        )
      )}

      {gifts && gifts.length > 0 && (
        <section className="ca-section" aria-label="Presentes enviados">
          <header>
            <h2>Seus presentes</h2>
          </header>
          <ul className="ca-gift-list">
            {gifts.map((gift) => (
              <li key={gift.id} className="ca-gift" data-status={gift.status}>
                <div className="ca-gift-top">
                  <span className="ca-gift-avatar" aria-hidden>
                    <UserRound size={18} />
                  </span>
                  <span>
                    <strong>Para {gift.recipientName}</strong>
                    <small>
                      {gift.packageName} · {formatMoney(gift.amountCents)}
                    </small>
                  </span>
                  <b className="ca-gift-status">
                    {gift.directPix?.disputed
                      ? 'Pix não localizado'
                      : gift.directPix?.reported
                        ? 'Aguardando o espaço'
                        : statusLabel[gift.status]}
                  </b>
                </div>

                {gift.status === 'ready' && gift.url && (
                  <>
                    <p className="ca-gift-meta">
                      {gift.openedAt ? (
                        <>
                          <Eye size={14} aria-hidden /> Aberto em {shortDate(gift.openedAt)}
                        </>
                      ) : (
                        <>
                          <Link2 size={14} aria-hidden /> Ainda não aberto
                        </>
                      )}
                      {gift.claimUntil ? ` · vale até ${shortDate(gift.claimUntil)}` : ''}
                    </p>
                    <a
                      className="ca-button ca-gift-whatsapp"
                      href={`https://wa.me/?text=${encodeURIComponent(shareText(gift, spaceName))}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <MessageCircle size={18} aria-hidden /> Enviar pelo WhatsApp
                    </a>
                    <div className="ca-gift-actions">
                      <button type="button" onClick={() => void copy(gift)}>
                        <Copy size={16} aria-hidden /> Copiar link
                      </button>
                      <button type="button" onClick={() => void shareOther(gift)}>
                        <Share2 size={16} aria-hidden /> Outro app
                      </button>
                      <button type="button" onClick={() => void renew(gift)}>
                        <RefreshCw size={16} aria-hidden /> Link novo
                      </button>
                      <button type="button" onClick={() => setKeeping(gift)}>
                        <Gift size={16} aria-hidden /> Ficar com ele
                      </button>
                    </div>
                  </>
                )}

                {gift.status === 'unclaimed' && (
                  <div className="ca-gift-actions">
                    <button type="button" onClick={() => setKeeping(gift)}>
                      <Gift size={16} aria-hidden /> Ficar com o pacote
                    </button>
                    <button type="button" onClick={() => void renew(gift)}>
                      <RefreshCw size={16} aria-hidden /> Enviar link novo
                    </button>
                  </div>
                )}

                {gift.status === 'awaiting' && gift.directPix && (
                  <div className="ca-gift-pix">
                    {gift.directPix.disputed ? (
                      <p className="ca-gift-meta">
                        O espaço não localizou o Pix. Envie o comprovante pelo WhatsApp.
                      </p>
                    ) : gift.directPix.reported ? (
                      <p className="ca-gift-meta">
                        <Hourglass size={14} aria-hidden />
                        <span>O espaço vai conferir. O link aparece aqui.</span>
                      </p>
                    ) : (
                      gift.directPix.pix && (
                        <p className="ca-gift-meta">
                          Pix para {gift.directPix.pix.holder}. Copie o código, pague no seu banco e
                          toque em “Já paguei”.
                        </p>
                      )
                    )}
                    {(!gift.directPix.reported || gift.directPix.disputed) &&
                      gift.directPix.pix && (
                        <>
                          <button
                            type="button"
                            className="ca-button"
                            onClick={() => void copyCode(gift.directPix!.pix!.code)}
                          >
                            <Copy size={18} aria-hidden /> Copiar código Pix
                          </button>
                          <button
                            type="button"
                            className="ca-button ghost"
                            onClick={() => void report(gift)}
                          >
                            <Check size={18} aria-hidden /> Já paguei
                          </button>
                        </>
                      )}
                    {gift.directPix.contactPhone && (
                      <a
                        className="ca-link"
                        href={`https://wa.me/${gift.directPix.contactPhone.replace(/\D/g, '')}?text=${encodeURIComponent(`Oi! Paguei um presente de ${formatMoney(gift.amountCents)} por Pix (${gift.packageName}, para ${gift.recipientName}). Pode confirmar?`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <MessageCircle size={16} aria-hidden /> Falar com o espaço
                      </a>
                    )}
                  </div>
                )}

                {gift.status === 'awaiting' && !gift.directPix && (
                  <div className="ca-gift-actions">
                    <button type="button" onClick={() => void resume(gift)}>
                      <CreditCard size={16} aria-hidden /> Concluir pagamento
                    </button>
                  </div>
                )}

                {gift.status === 'claimed' && gift.claimedAt && (
                  <p className="ca-gift-meta">
                    <Check size={14} aria-hidden /> {gift.recipientName.split(' ')[0]} resgatou em{' '}
                    {shortDate(gift.claimedAt)}
                  </p>
                )}
                {usageText(gift) && (
                  <p className="ca-gift-meta ca-gift-usage">
                    <CalendarClock size={14} aria-hidden /> {usageText(gift)}
                  </p>
                )}
                {gift.status === 'kept' && (
                  <p className="ca-gift-meta">
                    <Check size={14} aria-hidden /> Está em{' '}
                    <Link href="/cliente/servicos">Seus pacotes</Link>
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {keeping && (
        <Sheet title="Ficar com o pacote?" onClose={() => setKeeping(null)}>
          <div className="ca-detail">
            <p>
              {keeping.packageName} passa para a sua conta e o link enviado para{' '}
              {keeping.recipientName} deixa de funcionar.
            </p>
          </div>
          <button type="button" className="ca-button" onClick={() => void keep()}>
            Ficar com o pacote
          </button>
          <button type="button" className="ca-button ghost" onClick={() => setKeeping(null)}>
            Voltar
          </button>
        </Sheet>
      )}
    </div>
  )
}
