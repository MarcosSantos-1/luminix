'use client'

import { Button } from '@heroui/react'
import {
  BadgePercent,
  Bell,
  CalendarDays,
  Images,
  Package,
  PackagePlus,
  Palette,
  UserPlus,
  Wand,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { QuickModal } from './quick-modal'

type Intro = {
  title: string
  subtitle: string
  points: { icon: LucideIcon; title: string; text: string }[]
}

/** First visit to a section: what it does and what it needs. Finance has its own assistant. */
const intros: Record<string, Intro> = {
  estoque: {
    title: 'Seu estoque',
    subtitle: 'Saiba o que tem, o que está acabando e quanto cada produto custa.',
    points: [
      {
        icon: PackagePlus,
        title: 'Cadastre os produtos',
        text: 'Escolha nas sugestões do seu tipo de espaço ou adicione os seus.',
      },
      {
        icon: Package,
        title: 'Registre entradas e saídas',
        text: 'O saldo se atualiza a cada compra ou uso.',
      },
      {
        icon: Bell,
        title: 'Defina o mínimo',
        text: 'O produto é destacado quando chega nele, e antes de vencer.',
      },
    ],
  },
  marketing: {
    title: 'Seu marketing',
    subtitle: 'Artes e promoções prontas para divulgar o seu espaço.',
    points: [
      {
        icon: Palette,
        title: 'Confira a sua marca',
        text: 'Nome, cor, logo e jeito de falar entram em todas as peças.',
      },
      { icon: Wand, title: 'Crie com IA', text: 'Escolha o objetivo e receba a arte pronta.' },
      {
        icon: BadgePercent,
        title: 'Promoções e calendário',
        text: 'Planeje a semana e acompanhe o que está no ar.',
      },
    ],
  },
  midia: {
    title: 'Sua mídia',
    subtitle: 'As fotos do espaço e dos atendimentos em um só lugar.',
    points: [
      { icon: Images, title: 'Guarde as fotos', text: 'Envie do celular ou do computador.' },
      {
        icon: UserPlus,
        title: 'Ligue à cliente',
        text: 'Acompanhe a evolução de cada atendimento.',
      },
    ],
  },
  clientes: {
    title: 'Suas clientes',
    subtitle: 'Cadastro, histórico e contato de quem você atende.',
    points: [
      { icon: UserPlus, title: 'Cadastre', text: 'Só o nome e o WhatsApp já bastam para começar.' },
      {
        icon: CalendarDays,
        title: 'Acompanhe',
        text: 'Cada ficha mostra os horários e o que ela já fez.',
      },
    ],
  },
}

export function SectionIntro({ section, scope }: { section: string; scope: string }) {
  const intro = intros[section]
  const key = `luminix:intro:${scope}:${section}`
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!intro) return
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads storage once
      if (!window.localStorage.getItem(key)) setOpen(true)
    } catch {
      // No storage (private mode): no introduction rather than one at every visit.
    }
  }, [intro, key])
  if (!intro) return null
  const close = () => {
    try {
      window.localStorage.setItem(key, '1')
    } catch {
      // Same as above.
    }
    setOpen(false)
  }
  return (
    <QuickModal
      isOpen={open}
      onOpenChange={(next) => !next && close()}
      title={intro.title}
      subtitle={intro.subtitle}
      footer={<Button onPress={close}>Começar</Button>}
    >
      <ul className="manager-intro">
        {intro.points.map(({ icon: Icon, title, text }) => (
          <li key={title}>
            <span aria-hidden>
              <Icon size={20} />
            </span>
            <div>
              <strong>{title}</strong>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </QuickModal>
  )
}
