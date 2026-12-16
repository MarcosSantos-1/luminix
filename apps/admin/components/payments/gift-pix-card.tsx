'use client'

import { toast } from '@heroui/react'
import { Gift } from 'lucide-react'
import { useState } from 'react'
import type { ClinicApi } from '@/components/manager/settings/clinic-api'
import { SettingsCard, ToggleRow } from '@/components/manager/settings/settings-kit'

/** Gifts without Stripe (ADR-049): paid to the space's Pix and confirmed by the team. */
export function GiftPixCard({
  api,
  initial,
  hasKey,
}: {
  api: ClinicApi
  initial: boolean
  hasKey: boolean
}) {
  const [enabled, setEnabled] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function change(next: boolean) {
    setBusy(true)
    setEnabled(next)
    try {
      await api.put('settings/gift-pix', { enabled: next })
      toast.success(next ? 'Presente por Pix ligado.' : 'Presente por Pix desligado.')
    } catch {
      setEnabled(!next)
      toast.danger('Não foi possível salvar. Tente de novo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsCard
      icon={<Gift size={20} />}
      title="Presente por Pix"
      description="A cliente paga na sua chave Pix e você confirma o recebimento, no painel ou pelo WhatsApp. Vale quando o pagamento pelo app está desligado."
    >
      <ToggleRow
        title="Vender presentes por Pix"
        description={
          hasKey
            ? 'O link do presente só funciona depois que você confirmar.'
            : 'Cadastre e salve uma chave Pix primeiro.'
        }
        isSelected={enabled}
        disabled={busy || (!hasKey && !enabled)}
        onChange={(next) => void change(next)}
      />
    </SettingsCard>
  )
}
