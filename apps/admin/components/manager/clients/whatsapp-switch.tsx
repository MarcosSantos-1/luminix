'use client'

import { Switch } from '@heroui/react'
import { MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { showToast } from '@/components/ui/toast-notice'
import { useClinicResource, type ClinicApi } from '../settings/clinic-api'

/**
 * Avisos automáticos pelo WhatsApp do Luminix (boas-vindas com o link de cadastro, confirmação,
 * lembretes). Ligado por padrão em todo espaço; a gestora desliga aqui.
 */
export function WhatsappSwitch({ api }: { api: ClinicApi }) {
  const settings = useClinicResource<{ enabled: boolean; shared: boolean }>(
    api,
    'whatsapp/settings',
  )
  const [busy, setBusy] = useState(false)
  if (!settings.data?.shared) return null
  const enabled = settings.data.enabled

  async function change(next: boolean) {
    if (busy) return
    setBusy(true)
    try {
      await api.put('whatsapp/settings', { enabled: next })
      settings.setData({ ...settings.data!, enabled: next })
      showToast(next ? 'Avisos pelo WhatsApp ligados.' : 'Avisos pelo WhatsApp desligados.')
    } catch {
      showToast('Não foi possível salvar agora.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cc-consent">
      <Switch
        isSelected={enabled}
        isDisabled={busy}
        onChange={(next) => void change(next)}
        aria-label="Avisos automáticos pelo WhatsApp"
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <span className="mk-switch-label">
            <MessageCircle size={16} aria-hidden /> Avisos automáticos pelo WhatsApp do Luminix
          </span>
        </Switch.Content>
      </Switch>
      <p className="cc-hint">
        {enabled
          ? 'Cadastro novo, confirmação e lembretes saem sozinhos para as clientes que autorizaram.'
          : 'Desligado: nenhuma mensagem automática sai pelo WhatsApp deste espaço.'}
      </p>
    </div>
  )
}
