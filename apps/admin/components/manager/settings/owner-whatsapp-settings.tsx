'use client'

import { BarChart3, Banknote, CalendarHeart, Image as ImageIcon, MessageCircle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { formatBrPhone } from '@/lib/phone'
import { useClinicApi, useClinicResource } from './clinic-api'
import { SettingsCard, ToggleRow } from './settings-kit'

type Kind = 'agenda' | 'report' | 'payments' | 'art'
type OwnerWhatsapp = { phone: string | null; kinds: Record<Kind, boolean> }

const options: { kind: Kind; icon: ReactNode; title: string; description: string }[] = [
  {
    kind: 'agenda',
    icon: <CalendarHeart size={18} />,
    title: 'Bom dia com as clientes do dia',
    description: 'Todo dia em que você atende, a lista de horários logo cedo.',
  },
  {
    kind: 'report',
    icon: <BarChart3 size={18} />,
    title: 'Resumo do mês',
    description: 'No começo de cada mês, como foi o mês anterior.',
  },
  {
    kind: 'payments',
    icon: <Banknote size={18} />,
    title: 'Avisos de Pix e sinal',
    description:
      'Pix de sinal ou vale-presente para conferir e sinal para devolver. Desligado, eles continuam no Início do painel.',
  },
  {
    kind: 'art',
    icon: <ImageIcon size={18} />,
    title: 'Artes prontas',
    description: 'Quando uma arte feita no painel fica pronta.',
  },
]

/** Which Luminix messages reach the owner's own WhatsApp (0188). Each switch saves at once. */
export function OwnerWhatsappSettings({ clinicId }: { clinicId: string }) {
  const api = useClinicApi(clinicId)
  const resource = useClinicResource<OwnerWhatsapp>(api, 'settings/owner-whatsapp')
  const [busy, setBusy] = useState<Kind | null>(null)
  const [problem, setProblem] = useState('')
  const data = resource.data
  if (!data) return null

  async function change(kind: Kind, enabled: boolean) {
    if (!data) return
    setBusy(kind)
    setProblem('')
    resource.setData({ ...data, kinds: { ...data.kinds, [kind]: enabled } })
    try {
      await api.put('settings/owner-whatsapp', { kind, enabled })
    } catch {
      resource.setData(data)
      setProblem('Não foi possível salvar agora. Tente de novo.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <SettingsCard
      icon={<MessageCircle size={20} />}
      title="Mensagens do Luminix no seu WhatsApp"
      description={
        data.phone
          ? `Escolha o que o Luminix manda para ${formatBrPhone(data.phone)}. As mensagens para as suas clientes não mudam.`
          : 'Escolha o que o Luminix manda para o WhatsApp do espaço. As mensagens para as suas clientes não mudam.'
      }
    >
      {options.map((option) => (
        <ToggleRow
          key={option.kind}
          icon={option.icon}
          title={option.title}
          description={option.description}
          isSelected={data.kinds[option.kind]}
          disabled={busy === option.kind}
          onChange={(enabled) => void change(option.kind, enabled)}
        />
      ))}
      {problem ? (
        <p className="settings-muted" role="alert">
          {problem}
        </p>
      ) : null}
    </SettingsCard>
  )
}
