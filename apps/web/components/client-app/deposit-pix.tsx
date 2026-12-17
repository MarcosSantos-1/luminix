'use client'

import { Check, Clock3, Copy, QrCode } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { PixReportedDialog } from './pix-reported-dialog'
import { toast } from './toast'
import { reportDeposit } from '../../lib/client-app/store'
import type { Deposit } from '../../lib/client-app/types'

const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const keyLabels: Record<string, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  phone: 'Celular',
  random: 'Chave aleatória',
}

/**
 * Sinal por Pix do espaço (ADR-037): the code to paste in the bank app, and
 * "Já paguei". The space confirms after checking its statement; Luminix never holds the money.
 */
export function DepositPix({
  slug,
  appointmentId,
  deposit,
}: {
  slug: string
  appointmentId: string
  deposit: Deposit
}) {
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [informed, setInformed] = useState(false)
  const router = useRouter()

  if (deposit.status === 'confirmed')
    return (
      <div className="ca-deposit is-confirmed">
        <p className="ca-deposit-title">
          <Check size={18} aria-hidden /> Sinal de {money(deposit.cents)} confirmado
        </p>
        <small>O valor já foi abatido do total do atendimento.</small>
      </div>
    )
  if (deposit.status === 'expired')
    return (
      <div className="ca-deposit is-expired">
        <p className="ca-deposit-title">Este horário foi cancelado sem a confirmação do sinal.</p>
        <small>Se você pagou, fale com o espaço com o comprovante.</small>
      </div>
    )

  const reported = deposit.status === 'reported'
  return (
    <div className={`ca-deposit${reported ? ' is-reported' : ''}`}>
      <p className="ca-deposit-title">
        <QrCode size={18} aria-hidden /> Sinal de {money(deposit.cents)} por Pix
      </p>
      <p className="ca-deposit-note">
        <Clock3 size={15} aria-hidden />{' '}
        {reported
          ? 'Avisamos o espaço. Assim que o Pix for conferido, você recebe a confirmação.'
          : 'Pague o sinal e toque em “Já paguei” para o espaço conferir.'}
      </p>
      {deposit.disputed ? (
        <p className="ca-error" role="alert">
          Sinal não confirmado. Entre em contato com a clínica e envie o comprovante.
        </p>
      ) : null}
      {deposit.pix ? (
        <>
          <code className="ca-deposit-code">{deposit.pix.code}</code>
          <button
            type="button"
            className="ca-button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(deposit.pix!.code)
                setCopied(true)
                toast.success('Código Pix copiado', 'Cole no app do seu banco para pagar.')
                setTimeout(() => setCopied(false), 2500)
              } catch {
                setProblem('Não deu para copiar. Selecione o código e copie manualmente.')
              }
            }}
          >
            <Copy size={17} aria-hidden /> {copied ? 'Código copiado!' : 'Copiar Pix copia e cola'}
          </button>
          <small className="ca-deposit-key">
            {keyLabels[deposit.pix.keyType] ?? 'Chave'}: {deposit.pix.key} · {deposit.pix.holder}
          </small>
        </>
      ) : null}
      {reported ? null : (
        <button
          type="button"
          className="ca-button ghost"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const failure = await reportDeposit(slug, appointmentId)
            setBusy(false)
            setProblem(failure ?? '')
            if (!failure) setInformed(true)
          }}
        >
          {busy ? 'Enviando…' : 'Já paguei'}
        </button>
      )}
      {problem ? (
        <p className="ca-error" role="alert">
          {problem}
        </p>
      ) : null}
      <PixReportedDialog open={informed} kind="deposit" onDone={() => router.push('/cliente')} />
    </div>
  )
}
