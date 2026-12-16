'use client'

import { Button, toast } from '@heroui/react'
import { ArrowLeft, Check } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ClinicApiError,
  useClinicApi,
  useClinicResource,
  type ClinicApi,
} from '@/components/manager/settings/clinic-api'
import { toBody, toPayload, type RulesResponse } from '@/components/manager/settings/rules-settings'
import { LoadError, SettingsSkeleton } from '@/components/manager/settings/settings-kit'
import { depositProblem } from '@/components/onboarding/deposit-policy'
import type { Payload } from '@/components/onboarding/model'
import { PaymentsStep } from '@/components/onboarding/payments-step'
import type { FieldErrors } from '@/components/onboarding/ui'
import { formatPixKey, pixKeyProblem } from '@/lib/pix-key'
import { GiftCard } from './gift-pix-card'

const noPix = { keyType: null, key: '', holderName: '', holdMinutes: 60 }

/** The same checks the onboarding makes before leaving "Pagamentos". */
function problems(payload: Payload): FieldErrors {
  const preferences = payload.preferences
  const pix = preferences.pix ?? noPix
  const found: FieldErrors = {}
  const depositOn = (preferences.depositScope ?? 'none') !== 'none'
  if (depositOn) {
    const percent = preferences.depositPercent ?? 30
    if (!Number.isInteger(percent) || percent < 1 || percent > 100)
      found.depositPercent = 'Informe um percentual inteiro de 1 a 100.'
    if (!payload.services.some((service) => service.depositRequired))
      found.depositServices = 'Escolha ao menos um serviço com preço fixo.'
    const special = depositProblem(payload)
    if (special) found[special.field as keyof FieldErrors] = special.message
  }
  if (!preferences.acceptInApp) {
    const typed = pix.key.trim() ? pixKeyProblem(pix.keyType, pix.key) : null
    if (typed) found.pix = typed
    else if (depositOn && (!pix.keyType || !pix.key.trim()))
      found.pix = 'Informe a chave Pix que vai receber o sinal.'
  }
  return found
}

/**
 * Financeiro → Recebimentos: the onboarding's "Pagamentos", step by step, on the saved
 * configuration. One place to decide where the money goes, packages, deposit and absences.
 */
export function ReceiptsSetup({
  clinicId,
  clinicName,
  backHref,
}: {
  clinicId: string
  clinicName: string
  backHref: string
}) {
  const api = useClinicApi(clinicId)
  const resource = useClinicResource<RulesResponse>(api, 'booking-rules')
  const data = resource.data
  if (resource.error && !data)
    return <LoadError message={resource.error} onRetry={resource.reload} />
  if (!data) return <SettingsSkeleton cards={3} />
  if (!data.rules)
    return (
      <p className="ob2-copy">
        Os recebimentos são configurados na etapa Pagamentos do cadastro inicial. Conclua o cadastro
        para ajustar aqui.
      </p>
    )
  const payload = toPayload(clinicName, data, data.rules)
  payload.preferences.packagePaymentMode = data.packagePaymentMode ?? 'clinic_only'
  payload.preferences.pix = data.pix
    ? { ...data.pix, key: formatPixKey(data.pix.keyType, data.pix.key) }
    : noPix
  return (
    <>
      <Editor
        api={api}
        clinicId={clinicId}
        backHref={backHref}
        initial={payload}
        onSaved={resource.reload}
        gifts={<GiftCard api={api} data={data} />}
      />
    </>
  )
}

function Editor({
  api,
  clinicId,
  backHref,
  initial,
  onSaved,
  gifts,
}: {
  backHref: string
  gifts: ReactNode
  api: ClinicApi
  clinicId: string
  initial: Payload
  onSaved: () => void
}) {
  const [payload, setPayload] = useState(initial)
  const [saved, setSaved] = useState(initial)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(payload) !== JSON.stringify(saved)

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function save() {
    const found = problems(payload)
    setFieldErrors(found)
    const first = Object.values(found)[0]
    if (first) {
      // The message sits at the end of the page, possibly out of sight of the floating button.
      toast.danger(String(first))
      return setError(String(first))
    }
    setError('')
    setBusy(true)
    const preferences = payload.preferences
    try {
      await api.put('booking-rules', toBody(payload, preferences.pix ?? noPix))
      let waiting = false
      try {
        await api.put('payments/in-app', { enabled: preferences.acceptInApp })
      } catch (cause) {
        // Stripe has not received the account yet: the rest is saved all the same.
        if (!(cause instanceof ClinicApiError && cause.status === 409)) throw cause
        waiting = true
      }
      await api.put('payments/package-mode', {
        mode: waiting ? 'clinic_only' : preferences.packagePaymentMode,
      })
      setSaved(payload)
      // The gift card below depends on the saved Pix key.
      onSaved()
      if (waiting)
        toast.info(
          'Salvo. O pagamento pelo app liga depois que você enviar o cadastro na Stripe: aí é só salvar de novo.',
          { timeout: 8000 },
        )
      else toast.success('Recebimentos salvos.')
    } catch {
      const message = 'Não foi possível salvar. Confira os dados e tente de novo.'
      setError(message)
      toast.danger(message)
    } finally {
      setBusy(false)
    }
  }

  // On the page itself: inside the glass cards "fixed" would be relative to the card.
  const page = document.querySelector('main.ob2')
  const bar = (
    <div className="receipts-bar">
      <Link
        className="ob2-exit"
        href={backHref}
        onClick={(event) => {
          if (dirty && !window.confirm('Sair sem salvar as mudanças?')) event.preventDefault()
        }}
      >
        <ArrowLeft size={18} aria-hidden />
        Voltar
      </Link>
      <Button className="ob2-cta" isDisabled={busy || !dirty} onPress={() => void save()}>
        <Check size={18} aria-hidden />
        {busy ? 'Salvando…' : dirty ? 'Salvar' : 'Tudo salvo'}
      </Button>
    </div>
  )

  return (
    <>
      <PaymentsStep
        editing
        afterDeposit={gifts}
        clinicId={clinicId}
        payload={payload}
        setPayload={(next) => {
          setPayload(next)
          setError('')
        }}
        error={error}
        fieldErrors={fieldErrors}
        onReadyChange={ignore}
        onSettledChange={ignore}
        footer={null}
      />
      {page ? createPortal(bar, page) : null}
    </>
  )
}

// A stable function: the Stripe panel reports through effects that depend on it.
const ignore = () => {}
