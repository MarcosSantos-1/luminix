'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CreditCard, Plus, Trash2 } from 'lucide-react'
import {
  addCard,
  loadCards,
  removeCard,
  useClient,
  type Cards,
} from '../../../../../lib/client-app/store'

/** Cards Stripe keeps for her at the current space. The number is typed only on Stripe's page. */
export default function PaymentsPage() {
  const { space } = useClient()
  const slug = space?.summary.slug
  const [data, setData] = useState<Cards | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState('')
  const load = useCallback(async () => {
    if (slug) setData(await loadCards(slug))
  }, [slug])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state set after the request
    void load()
  }, [load])
  if (!space || !slug) return null

  async function add() {
    setBusy(true)
    const failure = await addCard(slug!)
    setError(failure ?? '')
    setBusy(false)
  }

  async function remove(id: string) {
    if (confirming !== id) return setConfirming(id)
    setBusy(true)
    const failure = await removeCard(slug!, id)
    setError(failure ?? '')
    await load()
    setConfirming('')
    setBusy(false)
  }

  return (
    <div className="ca-page ca-record">
      <header className="ca-record-head">
        <Link href="/cliente/perfil" className="ca-icon-button" aria-label="Voltar">
          <ArrowLeft size={18} aria-hidden />
        </Link>
        <h1>Pagamentos</h1>
      </header>
      {data === undefined && <p className="ca-lead">Carregando…</p>}
      {data === null && (
        <p className="ca-error" role="alert">
          Não foi possível abrir os pagamentos agora.
        </p>
      )}
      {data && !data.available && (
        <section className="ca-record-card">
          <h2>Pagamento no próprio espaço</h2>
          <p className="ca-lead">
            {space.summary.name} ainda não recebe pelo app, então não há cartão para salvar.
          </p>
        </section>
      )}
      {data?.available && (
        <>
          {data.cards.map((item) => (
            <section key={item.id} className="ca-record-card ca-record-person">
              <CreditCard size={22} aria-hidden />
              <div style={{ flex: 1 }}>
                <strong>
                  {item.brand.toUpperCase()} •••• {item.last4}
                </strong>
                <small>
                  Vence {String(item.expMonth).padStart(2, '0')}/{item.expYear}
                </small>
              </div>
              <button
                type="button"
                className="ca-chip-button"
                disabled={busy}
                onClick={() => void remove(item.id)}
              >
                <Trash2 size={14} aria-hidden /> {confirming === item.id ? 'Confirmar' : 'Remover'}
              </button>
            </section>
          ))}
          {!data.cards.length && <section className="ca-record-card">Nenhum cartão salvo.</section>}
          <button type="button" className="ca-button" disabled={busy} onClick={() => void add()}>
            <Plus size={17} aria-hidden /> Adicionar cartão
          </button>
          <p className="ca-lead">
            O cartão é guardado pela Stripe para {space.summary.name}; o Luminix não vê o número.
            Cada espaço tem os seus cartões. Pix não fica salvo.
          </p>
        </>
      )}
      <p className="ca-error" role="alert">
        {error}
      </p>
    </div>
  )
}
