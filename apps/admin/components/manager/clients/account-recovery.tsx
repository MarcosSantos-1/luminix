'use client'

import { Button } from '@heroui/react'
import { KeyRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { showToast } from '@/components/ui/toast-notice'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'

/**
 * For a client who cannot get into her account: sends the link to the e-mail she signs in with.
 * The space neither chooses the address nor sees it whole.
 */
export function AccountRecovery({ api, clientId }: { api: ClinicApi; clientId: string }) {
  const [email, setEmail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void api
      .get<{ email: string | null }>(`clients/${clientId}/account-recovery`)
      .then((body) => active && setEmail(body.email))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [api, clientId])

  if (!email) return null

  async function send() {
    setBusy(true)
    try {
      await api.post(`clients/${clientId}/account-recovery`, {})
      showToast(`Recuperação enviada para ${email}.`)
    } catch (caught) {
      showToast(
        caught instanceof ClinicApiError && caught.status === 429
          ? 'Já enviamos algumas vezes. Aguarde uma hora.'
          : 'Não foi possível enviar agora.',
        'error',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="cc-recovery" aria-label="Recuperação de conta">
      <strong>Recuperação de conta</strong>
      <small>
        A cliente entra com {email}. Ela recebe um link para criar uma senha nova. Se não tiver mais
        acesso a esse e-mail, oriente a falar com o suporte do Luminix.
      </small>
      <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => void send()}>
        <KeyRound size={15} aria-hidden />
        {busy ? 'Enviando…' : 'Enviar recuperação de acesso'}
      </Button>
    </section>
  )
}
